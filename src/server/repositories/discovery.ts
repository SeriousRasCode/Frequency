import { activeFor, byId, frequencyDto } from "./frequencies";
import { trackById } from "./catalog";

export type Filters = {
  moodId?: string;
  genreId?: string;
  trackId?: string;
  artistId?: string;
};
type Candidate = {
  id: string;
  userId: string;
  trackId: string;
  createdAt: number;
};
type Context = {
  trackId: string | null;
  artists: Set<string>;
  moods: Set<string>;
  genres: Set<string>;
};
const empty = (): Context => ({
  trackId: null,
  artists: new Set(),
  moods: new Set(),
  genres: new Set(),
});
export const jaccard = (a: Set<string>, b: Set<string>) => {
  const union = new Set([...a, ...b]).size;
  return union ? [...a].filter((v) => b.has(v)).length / union : 0;
};
export function rank(shared: {
  sameTrack: boolean;
  artist: boolean;
  moods: number;
  genres: number;
  ageHours: number;
}) {
  return (
    30 * Number(shared.sameTrack) +
    20 * Number(shared.artist) +
    30 * shared.moods +
    15 * shared.genres +
    5 * Math.max(0, 1 - shared.ageHours / 24)
  );
}
async function sets(
  db: D1Database,
  trackIds: string[],
  frequencyIds: string[],
) {
  const context = new Map<string, Context>();
  for (const id of trackIds) context.set(id, empty());
  if (trackIds.length) {
    const marks = trackIds.map(() => "?").join(",");
    const [artists, genres] = await Promise.all([
      db
        .prepare(
          `SELECT track_id AS trackId,artist_id AS value FROM track_artists WHERE track_id IN (${marks}) LIMIT 1000`,
        )
        .bind(...trackIds)
        .all<{ trackId: string; value: string }>(),
      db
        .prepare(
          `SELECT track_id AS trackId,genre_id AS value FROM track_genres WHERE track_id IN (${marks}) LIMIT 1000`,
        )
        .bind(...trackIds)
        .all<{ trackId: string; value: string }>(),
    ]);
    artists.results.forEach((r) =>
      context.get(r.trackId)?.artists.add(r.value),
    );
    genres.results.forEach((r) => context.get(r.trackId)?.genres.add(r.value));
  }
  const moods = new Map<string, Set<string>>();
  if (frequencyIds.length) {
    const marks = frequencyIds.map(() => "?").join(",");
    const rows = await db
      .prepare(
        `SELECT frequency_id AS frequencyId,mood_id AS value FROM frequency_moods WHERE frequency_id IN (${marks}) LIMIT 600`,
      )
      .bind(...frequencyIds)
      .all<{ frequencyId: string; value: string }>();
    rows.results.forEach((r) => {
      if (!moods.has(r.frequencyId)) moods.set(r.frequencyId, new Set());
      moods.get(r.frequencyId)!.add(r.value);
    });
  }
  return { context, moods };
}
export async function discover(
  db: D1Database,
  viewerId: string | null,
  filters: Filters,
  snapshot: number,
  offset: number,
  limit: number,
) {
  const conditions = [
    "f.status='published'",
    "f.visibility IN ('public','anonymous')",
    "f.expires_at>?",
    "f.created_at<=?",
    "t.status='active'",
    "u.deleted_at IS NULL",
  ];
  const args: (string | number)[] = [Date.now(), snapshot];
  if (viewerId) {
    conditions.push(
      "f.user_id<>?",
      "NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=f.user_id) OR (b.blocker_id=f.user_id AND b.blocked_id=?))",
    );
    args.push(viewerId, viewerId, viewerId);
  }
  if (filters.trackId) {
    conditions.push("f.track_id=?");
    args.push(filters.trackId);
  }
  if (filters.moodId) {
    conditions.push(
      "EXISTS(SELECT 1 FROM frequency_moods fm WHERE fm.frequency_id=f.id AND fm.mood_id=?)",
    );
    args.push(filters.moodId);
  }
  if (filters.genreId) {
    conditions.push(
      "EXISTS(SELECT 1 FROM track_genres tg WHERE tg.track_id=f.track_id AND tg.genre_id=?)",
    );
    args.push(filters.genreId);
  }
  if (filters.artistId) {
    conditions.push(
      "EXISTS(SELECT 1 FROM track_artists ta WHERE ta.track_id=f.track_id AND ta.artist_id=?)",
    );
    args.push(filters.artistId);
  }
  const rows = await db
    .prepare(
      `SELECT f.id,f.user_id AS userId,f.track_id AS trackId,f.created_at AS createdAt FROM frequencies f JOIN tracks t ON t.id=f.track_id JOIN users u ON u.id=f.user_id WHERE ${conditions.join(" AND ")} ORDER BY f.created_at DESC,f.id DESC LIMIT 200`,
    )
    .bind(...args)
    .all<Candidate>();
  const candidates = rows.results;
  const own = viewerId ? await activeFor(db, viewerId) : null;
  const ids = [
    ...new Set([
      ...candidates.map((r) => r.trackId),
      ...(own ? [own.trackId] : []),
    ]),
  ];
  const { context, moods } = await sets(db, ids, [
    ...candidates.map((r) => r.id),
    ...(own ? [own.id] : []),
  ]);
  const reference = own ? (context.get(own.trackId) ?? empty()) : empty();
  const ownMoods = own
    ? (moods.get(own.id) ?? new Set<string>())
    : new Set<string>();
  const scored = candidates
    .map((row) => {
      const item = context.get(row.trackId) ?? empty();
      const sameTrack = own?.trackId === row.trackId;
      const artist = [...reference.artists].some((id) => item.artists.has(id));
      const moodScore = jaccard(ownMoods, moods.get(row.id) ?? new Set());
      const genreScore = jaccard(reference.genres, item.genres);
      const score = rank({
        sameTrack,
        artist,
        moods: moodScore,
        genres: genreScore,
        ageHours: (snapshot - row.createdAt) / 3_600_000,
      });
      const reasons = [
        sameTrack && "same song",
        artist && "shared artist",
        moodScore > 0 && "shared mood",
        genreScore > 0 && "shared genre",
      ].filter((v): v is string => Boolean(v));
      return { ...row, score, reasons };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.createdAt - a.createdAt ||
        a.id.localeCompare(b.id),
    );
  const ordered: typeof scored = [];
  const seen = new Set<string>();
  while (scored.length) {
    const diverse = (ordered.length + 1) % 5 === 0;
    const index = diverse ? scored.findIndex((r) => !seen.has(r.trackId)) : 0;
    const item = scored.splice(index < 0 ? 0 : index, 1)[0]!;
    ordered.push(item);
    seen.add(item.trackId);
  }
  const page = ordered.slice(offset, offset + limit);
  const items = await Promise.all(
    page.map(async (item) => {
      const row = await byId(db, item.id);
      if (!row || !(await accessible(db, item.id, viewerId))) return null;
      const dto = await frequencyDto(db, row, false);
      const viewerResonated = viewerId
        ? Boolean(
            await db
              .prepare(
                "SELECT 1 FROM resonances WHERE user_id=? AND frequency_id=?",
              )
              .bind(viewerId, item.id)
              .first(),
          )
        : false;
      return { ...dto, viewerResonated, relevanceReasons: item.reasons };
    }),
  );
  return {
    items: items.filter((v): v is NonNullable<typeof v> => v !== null),
    nextOffset: offset + limit < ordered.length ? offset + limit : null,
  };
}
export async function accessible(
  db: D1Database,
  id: string,
  viewerId: string | null,
) {
  const row = await byId(db, id);
  if (
    !row ||
    row.status !== "published" ||
    row.visibility === "private" ||
    row.expiresAt <= Date.now()
  )
    return null;
  if (!(await trackById(db, row.trackId))) return null;
  if (
    viewerId &&
    (row.userId === viewerId ||
      (await db
        .prepare(
          "SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1",
        )
        .bind(viewerId, row.userId, row.userId, viewerId)
        .first()))
  )
    return null;
  return row;
}
