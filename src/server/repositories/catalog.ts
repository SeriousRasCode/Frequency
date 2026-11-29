import { sha256 } from "../services/security";

export type TrackDto = {
  id: string;
  title: string;
  album: string | null;
  artworkUrl: string | null;
  artists: { id: string; name: string }[];
  links: { provider: string; url: string }[];
};
export const normalize = (value: string) =>
  value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();

export async function trackById(
  db: D1Database,
  id: string,
): Promise<TrackDto | null> {
  const track = await db
    .prepare(
      "SELECT id,title,album,artwork_url AS artworkUrl FROM tracks WHERE id=? AND status='active'",
    )
    .bind(id)
    .first<{
      id: string;
      title: string;
      album: string | null;
      artworkUrl: string | null;
    }>();
  if (!track) return null;
  const [artists, links] = await Promise.all([
    db
      .prepare(
        "SELECT a.id,a.name FROM artists a JOIN track_artists ta ON ta.artist_id=a.id WHERE ta.track_id=? ORDER BY ta.position LIMIT 20",
      )
      .bind(id)
      .all<{ id: string; name: string }>(),
    db
      .prepare("SELECT provider,url FROM track_links WHERE track_id=? LIMIT 20")
      .bind(id)
      .all<{ provider: string; url: string }>(),
  ]);
  return { ...track, artists: artists.results, links: links.results };
}

export async function searchTracks(
  db: D1Database,
  query: string,
  limit = 20,
): Promise<TrackDto[]> {
  const normalized = normalize(query);
  const escaped = normalized.replace(/[\\%_]/g, "\\$&");
  const rows = await db
    .prepare(
      "SELECT DISTINCT t.id FROM tracks t LEFT JOIN track_artists ta ON ta.track_id=t.id LEFT JOIN artists a ON a.id=ta.artist_id WHERE t.status='active' AND (t.normalized_title LIKE ? ESCAPE '\\' OR a.normalized_name LIKE ? ESCAPE '\\') ORDER BY t.normalized_title,t.id LIMIT ?",
    )
    .bind(`${escaped}%`, `${escaped}%`, Math.min(limit, 20))
    .all<{ id: string }>();
  return (
    await Promise.all(rows.results.map((row) => trackById(db, row.id)))
  ).filter((row): row is TrackDto => row !== null);
}

export async function createManualTrack(
  db: D1Database,
  input: {
    title: string;
    artists: string[];
    album?: string;
    link?: { provider: string; url: string };
  },
): Promise<TrackDto> {
  const title = input.title.trim().normalize("NFKC");
  const artistNames = input.artists.map((a) => a.trim().normalize("NFKC"));
  const normalizedTitle = normalize(title);
  const normalizedArtists = artistNames.map(normalize);
  const fingerprint = await sha256(
    JSON.stringify([normalizedTitle, normalizedArtists]),
  );
  const known = await db
    .prepare(
      "SELECT track_id AS id FROM manual_track_keys WHERE fingerprint=? LIMIT 1",
    )
    .bind(fingerprint)
    .first<{ id: string }>();
  if (known) return (await trackById(db, known.id))!;
  const candidates = await db
    .prepare(
      "SELECT t.id FROM tracks t JOIN track_artists ta ON ta.track_id=t.id JOIN artists a ON a.id=ta.artist_id WHERE t.normalized_title=? AND a.normalized_name=? AND t.status='active' LIMIT 20",
    )
    .bind(normalizedTitle, normalizedArtists[0])
    .all<{ id: string }>();
  for (const candidate of candidates.results) {
    const existing = await trackById(db, candidate.id);
    if (
      existing &&
      existing.artists.length === normalizedArtists.length &&
      existing.artists.every(
        (a, i) => normalize(a.name) === normalizedArtists[i],
      )
    )
      return existing;
  }
  const id = crypto.randomUUID();
  const artistRows: { id: string; name: string }[] = [];
  for (const [index, name] of artistNames.entries()) {
    const proposedId = crypto.randomUUID();
    await db
      .prepare(
        "INSERT OR IGNORE INTO artists(id,name,normalized_name) VALUES(?,?,?)",
      )
      .bind(proposedId, name, normalizedArtists[index])
      .run();
    const existing = await db
      .prepare("SELECT id FROM artists WHERE normalized_name=? LIMIT 1")
      .bind(normalizedArtists[index])
      .first<{ id: string }>();
    artistRows.push({ id: existing!.id, name });
  }
  const statements: D1PreparedStatement[] = [];
  statements.push(
    db
      .prepare(
        "INSERT INTO tracks(id,title,normalized_title,album,created_at,status) VALUES(?,?,?,?,?,'active')",
      )
      .bind(id, title, normalizedTitle, input.album ?? null, Date.now()),
  );
  artistRows.forEach((artist, i) =>
    statements.push(
      db
        .prepare(
          "INSERT INTO track_artists(track_id,artist_id,position) VALUES(?,?,?)",
        )
        .bind(id, artist.id, i),
    ),
  );
  if (input.link)
    statements.push(
      db
        .prepare(
          "INSERT INTO track_links(id,track_id,provider,url) VALUES(?,?,?,?)",
        )
        .bind(crypto.randomUUID(), id, input.link.provider, input.link.url),
    );
  statements.push(
    db
      .prepare(
        "INSERT INTO manual_track_keys(fingerprint,track_id) VALUES(?,?)",
      )
      .bind(fingerprint, id),
  );
  try {
    await db.batch(statements);
  } catch {
    const winner = await db
      .prepare(
        "SELECT track_id AS id FROM manual_track_keys WHERE fingerprint=? LIMIT 1",
      )
      .bind(fingerprint)
      .first<{ id: string }>();
    if (winner) return (await trackById(db, winner.id))!;
    throw new Error("MANUAL_TRACK_WRITE_FAILED");
  }
  return (await trackById(db, id))!;
}

export async function taxonomy(
  db: D1Database,
  kind: "moods" | "genres",
  locale: "en" | "am",
) {
  const singular = kind === "moods" ? "mood" : "genre";
  return (
    await db
      .prepare(
        `SELECT x.id,x.slug,COALESCE(tr.label,x.name) AS label FROM ${kind} x LEFT JOIN ${singular}_translations tr ON tr.${singular}_id=x.id AND tr.locale=? ORDER BY x.name LIMIT 100`,
      )
      .bind(locale)
      .all<{ id: string; slug: string; label: string }>()
  ).results;
}
