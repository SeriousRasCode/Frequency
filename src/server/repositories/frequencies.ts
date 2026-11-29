import { trackById } from "./catalog";

export const DAY_MS = 86_400_000;
type Row = {
  id: string;
  userId: string;
  trackId: string;
  thought: string | null;
  privateNote: string | null;
  visibility: "public" | "anonymous" | "private";
  status: "published" | "archived" | "removed";
  createdAt: number;
  expiresAt: number;
  updatedAt: number;
  version: number;
  displayName: string | null;
  username: string | null;
  role: string;
};
const select =
  "SELECT f.id,f.user_id AS userId,f.track_id AS trackId,f.thought,f.private_note AS privateNote,f.visibility,f.status,f.created_at AS createdAt,f.expires_at AS expiresAt,f.updated_at AS updatedAt,f.version,u.display_name AS displayName,u.username,u.role FROM frequencies f JOIN users u ON u.id=f.user_id";

export async function validReferences(
  db: D1Database,
  trackId: string,
  moodIds: string[],
) {
  const track = await trackById(db, trackId);
  if (!track) return false;
  const rows = await db
    .prepare(
      `SELECT id FROM moods WHERE id IN (${moodIds.map(() => "?").join(",")}) LIMIT 3`,
    )
    .bind(...moodIds)
    .all<{ id: string }>();
  return rows.results.length === moodIds.length;
}

export async function frequencyDto(db: D1Database, row: Row, owner: boolean) {
  const moods = (
    await db
      .prepare(
        "SELECT m.id,m.slug,m.name AS label FROM moods m JOIN frequency_moods fm ON fm.mood_id=m.id WHERE fm.frequency_id=? ORDER BY m.name LIMIT 3",
      )
      .bind(row.id)
      .all<{ id: string; slug: string; label: string }>()
  ).results;
  const base = {
    id: row.id,
    track: await trackById(db, row.trackId),
    moods,
    thought: row.thought,
    visibility: row.visibility,
    status: row.status,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    author:
      row.visibility === "public"
        ? { displayName: row.displayName ?? row.username ?? "Member" }
        : null,
  };
  return owner
    ? {
        ...base,
        privateNote: row.privateNote,
        version: row.version,
        updatedAt: row.updatedAt,
      }
    : base;
}

export async function byId(db: D1Database, id: string) {
  return (
    (await db
      .prepare(`${select} WHERE f.id=? LIMIT 1`)
      .bind(id)
      .first<Row>()) ?? null
  );
}

export async function activeFor(db: D1Database, userId: string) {
  return (
    (await db
      .prepare(
        `${select} JOIN active_frequencies af ON af.frequency_id=f.id WHERE af.user_id=? LIMIT 1`,
      )
      .bind(userId)
      .first<Row>()) ?? null
  );
}

export async function publish(
  db: D1Database,
  userId: string,
  input: {
    trackId: string;
    moodIds: string[];
    thought?: string;
    visibility: "public" | "anonymous" | "private";
  },
  key: string | null,
  hash: string | null,
) {
  const id = crypto.randomUUID();
  const now = Date.now();
  const statements = [
    db
      .prepare(
        "INSERT INTO frequencies(id,user_id,track_id,thought,visibility,created_at,expires_at,updated_at,idempotency_key,request_hash) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        id,
        userId,
        input.trackId,
        input.thought ?? null,
        input.visibility,
        now,
        now + DAY_MS,
        now,
        key,
        hash,
      ),
    ...input.moodIds.map((moodId) =>
      db
        .prepare(
          "INSERT INTO frequency_moods(frequency_id,mood_id) VALUES(?,?)",
        )
        .bind(id, moodId),
    ),
    db
      .prepare(
        "UPDATE frequencies SET status='archived',updated_at=?,version=version+1 WHERE user_id=? AND status='published' AND id<>?",
      )
      .bind(now, userId, id),
    db
      .prepare(
        "INSERT INTO active_frequencies(user_id,frequency_id) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET frequency_id=excluded.frequency_id",
      )
      .bind(userId, id),
  ];
  try {
    await db.batch(statements);
  } catch (error) {
    if (key) {
      const existing = await db
        .prepare(
          "SELECT id,request_hash AS requestHash FROM frequencies WHERE user_id=? AND idempotency_key=? LIMIT 1",
        )
        .bind(userId, key)
        .first<{ id: string; requestHash: string }>();
      if (existing)
        return {
          row: (await byId(db, existing.id))!,
          replay: true,
          conflict: existing.requestHash !== hash,
        };
    }
    throw error;
  }
  return { row: (await byId(db, id))!, replay: false, conflict: false };
}

export async function updateFrequency(
  db: D1Database,
  id: string,
  userId: string,
  version: number,
  input: {
    moodIds?: string[];
    thought?: string | null;
    visibility?: "public" | "anonymous" | "private";
    privateNote?: string | null;
  },
) {
  const row = await byId(db, id);
  if (!row || row.userId !== userId || row.status === "removed")
    return "missing" as const;
  if (row.version !== version) return "conflict" as const;
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        "UPDATE frequencies SET thought=?,visibility=?,private_note=?,updated_at=?,version=version+1 WHERE id=? AND user_id=? AND version=? AND status<>'removed'",
      )
      .bind(
        input.thought === undefined ? row.thought : input.thought,
        input.visibility ?? row.visibility,
        input.privateNote === undefined ? row.privateNote : input.privateNote,
        Date.now(),
        id,
        userId,
        version,
      ),
  ];
  // A failed conditional update must abort the batch before mood changes.
  statements.push(
    db.prepare("INSERT INTO frequency_write_guard(value) SELECT changes()"),
  );
  statements.push(db.prepare("DELETE FROM frequency_write_guard"));
  if (input.moodIds) {
    statements.push(
      db.prepare("DELETE FROM frequency_moods WHERE frequency_id=?").bind(id),
    );
    statements.push(
      ...input.moodIds.map((moodId) =>
        db
          .prepare(
            "INSERT INTO frequency_moods(frequency_id,mood_id) VALUES(?,?)",
          )
          .bind(id, moodId),
      ),
    );
  }
  try {
    await db.batch(statements);
  } catch {
    return "conflict" as const;
  }
  return (await byId(db, id))!;
}

export async function removeFrequency(
  db: D1Database,
  id: string,
  userId: string,
) {
  const row = await byId(db, id);
  if (!row || row.userId !== userId || row.status === "removed") return false;
  await db.batch([
    db
      .prepare(
        "DELETE FROM active_frequencies WHERE user_id=? AND frequency_id=?",
      )
      .bind(userId, id),
    db
      .prepare("DELETE FROM frequencies WHERE id=? AND user_id=?")
      .bind(id, userId),
  ]);
  return true;
}
