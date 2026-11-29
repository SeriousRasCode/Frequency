import { randomToken, sha256 } from "../services/security";
import { trackById } from "./catalog";

export type LetterRow = {
  id: string;
  senderId: string;
  trackId: string;
  message: string | null;
  signed: number;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
};
const columns =
  "id,sender_id AS senderId,track_id AS trackId,message,signed,created_at AS createdAt,expires_at AS expiresAt,revoked_at AS revokedAt";
export async function letterFromToken(
  db: D1Database,
  token: string,
  now = Date.now(),
) {
  return db
    .prepare(
      `SELECT ${columns} FROM song_letters WHERE token_hash=? AND revoked_at IS NULL AND expires_at>? LIMIT 1`,
    )
    .bind(await sha256(token), now)
    .first<LetterRow>();
}
export async function letterDto(db: D1Database, row: LetterRow) {
  const sender = row.signed
    ? await db
        .prepare(
          "SELECT display_name AS name FROM users WHERE id=? AND deleted_at IS NULL LIMIT 1",
        )
        .bind(row.senderId)
        .first<{ name: string | null }>()
    : null;
  return {
    track: await trackById(db, row.trackId),
    message: row.message,
    senderDisplayName: sender?.name ?? null,
    expiresAt: row.expiresAt,
  };
}
export async function createLetter(
  db: D1Database,
  senderId: string,
  input: {
    trackId: string;
    message?: string;
    signed: boolean;
    expiryDays: 1 | 7 | 30;
  },
  key: string | null,
  hash: string | null,
) {
  const token = randomToken();
  const now = Date.now();
  const id = crypto.randomUUID();
  try {
    await db
      .prepare(
        "INSERT INTO song_letters(id,sender_id,track_id,message,signed,token_hash,created_at,expires_at,idempotency_key,request_hash) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        id,
        senderId,
        input.trackId,
        input.message?.trim() || null,
        Number(input.signed),
        await sha256(token),
        now,
        now + input.expiryDays * 86_400_000,
        key,
        hash,
      )
      .run();
    return {
      status: "created" as const,
      id,
      token,
      expiresAt: now + input.expiryDays * 86_400_000,
    };
  } catch (error) {
    if (!key) throw error;
    const existing = await db
      .prepare(
        "SELECT id,request_hash AS requestHash FROM song_letters WHERE sender_id=? AND idempotency_key=?",
      )
      .bind(senderId, key)
      .first<{ id: string; requestHash: string }>();
    if (!existing) throw error;
    return { status: "conflict" as const, id: existing.id };
  }
}
