export const PULSE_MIN_PEOPLE = 10;
const PAGE = 500;
const MAX_PAGES = 20;

type Row = {
  id: string;
  userId: string;
  trackId: string;
  country: string | null;
  createdAt: number;
};
type Aggregate = {
  key: string;
  label: string;
  posts: number;
  contributors: number;
};
type Pulse = {
  date: string;
  through: number;
  minimumContributors: number;
  total: number | null;
  moods: Aggregate[];
  tracks: Aggregate[];
  artists: Aggregate[];
  genres: Aggregate[];
  countries: Aggregate[];
};

function add(map: Map<string, Set<string>>, key: string, user: string) {
  const people = map.get(key) ?? new Set<string>();
  people.add(user);
  map.set(key, people);
}
function published(map: Map<string, Set<string>>, limit = 20): Aggregate[] {
  return [...map]
    .filter(([, people]) => people.size >= PULSE_MIN_PEOPLE)
    .map(([key, people]) => ({
      key,
      label: key,
      posts: people.size,
      contributors: people.size,
    }))
    .sort((a, b) => b.posts - a.posts || a.key.localeCompare(b.key))
    .slice(0, limit);
}

async function labeled(
  db: D1Database,
  kind: "moods" | "tracks" | "artists" | "genres",
  rows: Aggregate[],
  locale: "en" | "am",
) {
  if (!rows.length) return rows;
  const keys = rows.map((row) => row.key);
  const placeholders = keys.map(() => "?").join(",");
  const query =
    kind === "moods" || kind === "genres"
      ? `SELECT base.id,COALESCE(tr.label,base.name) AS label FROM ${kind} base LEFT JOIN ${kind === "moods" ? "mood_translations" : "genre_translations"} tr ON tr.${kind === "moods" ? "mood_id" : "genre_id"}=base.id AND tr.locale=? WHERE base.id IN (${placeholders})`
      : `SELECT id,${kind === "tracks" ? "title" : "name"} AS label FROM ${kind} WHERE id IN (${placeholders})`;
  const result = await db
    .prepare(query)
    .bind(...(kind === "moods" || kind === "genres" ? [locale] : []), ...keys)
    .all<{ id: string; label: string }>();
  const labels = new Map(result.results.map((row) => [row.id, row.label]));
  return rows.map((row) => ({ ...row, label: labels.get(row.key) ?? row.key }));
}

// Each pass reads at most 10,001 eligible posts. If that ceiling is reached we fail closed
// instead of publishing a partial aggregate. Reconciliation is from current source rows:
// removals, privacy edits, expiry and account deletion are reflected on the next request.
export async function pulseToday(
  db: D1Database,
  now = Date.now(),
  locale: "en" | "am" = "en",
): Promise<Pulse | null> {
  const date = new Date(now).toISOString().slice(0, 10);
  const start = Date.parse(`${date}T00:00:00.000Z`);
  const maps = {
    moods: new Map<string, Set<string>>(),
    tracks: new Map<string, Set<string>>(),
    artists: new Map<string, Set<string>>(),
    genres: new Map<string, Set<string>>(),
    countries: new Map<string, Set<string>>(),
  };
  const rows: Row[] = [];
  let cursor: { createdAt: number; id: string } | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch: D1Result<Row> = await db
      .prepare(
        `SELECT f.id,f.user_id AS userId,f.track_id AS trackId,f.created_at AS createdAt,
      CASE WHEN p.country_opt_in=1 THEN u.country_code ELSE NULL END AS country
      FROM frequencies f JOIN users u ON u.id=f.user_id JOIN user_preferences p ON p.user_id=u.id
      JOIN tracks t ON t.id=f.track_id
      WHERE f.status='published' AND f.visibility IN ('public','anonymous')
      AND f.created_at>=? AND f.created_at<=? AND f.expires_at>?
      ${cursor ? "AND (f.created_at>? OR (f.created_at=? AND f.id>?))" : ""}
      AND u.deleted_at IS NULL AND t.status='active' ORDER BY f.created_at,f.id LIMIT ?`,
      )
      .bind(
        start,
        now,
        now,
        ...(cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : []),
        PAGE + 1,
      )
      .all<Row>();
    rows.push(...batch.results.slice(0, PAGE));
    if (batch.results.length <= PAGE) break;
    const last: Row = batch.results[PAGE - 1]!;
    cursor = { createdAt: last.createdAt, id: last.id };
    if (page === MAX_PAGES - 1) return null;
  }
  if (rows.length === 0)
    return {
      date,
      through: now,
      minimumContributors: PULSE_MIN_PEOPLE,
      total: null,
      moods: [],
      tracks: [],
      artists: [],
      genres: [],
      countries: [],
    };
  const ids = rows.map((r) => r.id);
  const users = new Map(rows.map((r) => [r.id, r.userId]));
  const trackIds = [...new Set(rows.map((r) => r.trackId))];
  for (const row of rows) {
    add(maps.tracks, row.trackId, row.userId);
    if (row.country) add(maps.countries, row.country, row.userId);
  }
  // SQLite's variable limit is respected by fixed chunks. All joins remain keyed.
  for (let i = 0; i < ids.length; i += PAGE) {
    const chunk = ids.slice(i, i + PAGE);
    const result = await db
      .prepare(
        `SELECT frequency_id AS id,mood_id AS key FROM frequency_moods WHERE frequency_id IN (${chunk.map(() => "?").join(",")})`,
      )
      .bind(...chunk)
      .all<{ id: string; key: string }>();
    for (const row of result.results)
      add(maps.moods, row.key, users.get(row.id)!);
  }
  for (let i = 0; i < trackIds.length; i += PAGE) {
    const chunk = trackIds.slice(i, i + PAGE);
    for (const [table, column, destination] of [
      ["track_artists", "artist_id", maps.artists],
      ["track_genres", "genre_id", maps.genres],
    ] as const) {
      const result = await db
        .prepare(
          `SELECT track_id AS trackId,${column} AS key FROM ${table} WHERE track_id IN (${chunk.map(() => "?").join(",")})`,
        )
        .bind(...chunk)
        .all<{ trackId: string; key: string }>();
      const byTrack = new Map<string, string[]>();
      for (const row of result.results)
        byTrack.set(row.trackId, [
          ...(byTrack.get(row.trackId) ?? []),
          row.key,
        ]);
      for (const post of rows)
        for (const key of byTrack.get(post.trackId) ?? [])
          add(destination, key, post.userId);
    }
  }
  const total = new Set(rows.map((r) => r.userId)).size;
  return {
    date,
    through: now,
    minimumContributors: PULSE_MIN_PEOPLE,
    total: total >= PULSE_MIN_PEOPLE ? total : null,
    moods: await labeled(db, "moods", published(maps.moods), locale),
    tracks: await labeled(db, "tracks", published(maps.tracks), locale),
    artists: await labeled(db, "artists", published(maps.artists), locale),
    genres: await labeled(db, "genres", published(maps.genres), locale),
    countries: published(maps.countries),
  };
}
