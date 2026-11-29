import { randomToken, SESSION_MS, sha256 } from "../services/security";

export type Role = "guest" | "user" | "moderator" | "admin";
export type Self = {
  id: string;
  role: Role;
  username: string | null;
  displayName: string | null;
  email: string | null;
  countryCode: string | null;
  preferences: {
    locale: "en" | "am";
    theme: "dark" | "light" | "system";
    timezone: string;
    countryOptIn: boolean;
  };
};
export type Session = {
  id: string;
  userId: string;
  role: Role;
  csrfHash: string;
};
export function hasRole(
  session: Session | null,
  minimum: "guest" | "user" | "moderator" | "admin",
) {
  if (!session) return false;
  const rank: Record<Role, number> = {
    guest: 0,
    user: 1,
    moderator: 2,
    admin: 3,
  };
  return rank[session.role] >= rank[minimum];
}

export async function readSession(
  db: D1Database,
  token?: string,
): Promise<Session | null> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return (
    (await db
      .prepare(
        "SELECT s.id,s.user_id AS userId,u.role,s.csrf_hash AS csrfHash FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.deleted_at IS NULL LIMIT 1",
      )
      .bind(await sha256(token), Date.now())
      .first<Session>()) ?? null
  );
}

export async function readSelf(
  db: D1Database,
  userId: string,
): Promise<Self | null> {
  const row = await db
    .prepare(
      "SELECT u.id,u.role,u.username,u.display_name AS displayName,u.email,u.country_code AS countryCode,p.locale,p.theme,p.timezone,p.country_opt_in AS countryOptIn FROM users u JOIN user_preferences p ON p.user_id=u.id WHERE u.id=? AND u.deleted_at IS NULL LIMIT 1",
    )
    .bind(userId)
    .first<
      Omit<Self, "preferences"> & {
        locale: "en" | "am";
        theme: "dark" | "light" | "system";
        timezone: string;
        countryOptIn: number;
      }
    >();
  if (!row) return null;
  const { locale, theme, timezone, countryOptIn, ...user } = row;
  return {
    ...user,
    preferences: { locale, theme, timezone, countryOptIn: countryOptIn === 1 },
  };
}

export async function newSession(
  db: D1Database,
  userId: string,
  revokeId?: string,
) {
  const token = randomToken();
  const csrf = randomToken();
  const id = crypto.randomUUID();
  const now = Date.now();
  const statements = [
    db
      .prepare(
        "INSERT INTO sessions(id,user_id,token_hash,csrf_hash,expires_at,created_at) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        id,
        userId,
        await sha256(token),
        await sha256(csrf),
        now + SESSION_MS,
        now,
      ),
  ];
  if (revokeId)
    statements.unshift(
      db
        .prepare(
          "UPDATE sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL",
        )
        .bind(now, revokeId),
    );
  await db.batch(statements);
  return { token, csrf, id };
}

export async function createGuest(db: D1Database) {
  const userId = crypto.randomUUID();
  const now = Date.now();
  const token = randomToken();
  const csrf = randomToken();
  const sessionId = crypto.randomUUID();
  await db.batch([
    db
      .prepare("INSERT INTO users(id,role,created_at) VALUES(?,'guest',?)")
      .bind(userId, now),
    db.prepare("INSERT INTO user_preferences(user_id) VALUES(?)").bind(userId),
    db
      .prepare(
        "INSERT INTO sessions(id,user_id,token_hash,csrf_hash,expires_at,created_at) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        sessionId,
        userId,
        await sha256(token),
        await sha256(csrf),
        now + SESSION_MS,
        now,
      ),
  ]);
  return { userId, token, csrf };
}

export async function takeRateLimit(
  db: D1Database,
  bucket: string,
  limit: number,
  windowMs: number,
) {
  const now = Date.now();
  const start = Math.floor(now / windowMs) * windowMs;
  const result = await db
    .prepare(
      "INSERT INTO rate_limits(bucket,window_start,count) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET window_start=excluded.window_start,count=CASE WHEN rate_limits.window_start=excluded.window_start THEN rate_limits.count+1 ELSE 1 END WHERE rate_limits.window_start<>excluded.window_start OR rate_limits.count<? RETURNING count",
    )
    .bind(bucket, start, limit)
    .first<{ count: number }>();
  return result !== null;
}

export async function exportAccount(db: D1Database, userId: string) {
  const user = await readSelf(db, userId);
  const frequencies = (
    await db
      .prepare(
        "SELECT id,track_id AS trackId,thought,private_note AS privateNote,visibility,status,created_at AS createdAt,expires_at AS expiresAt,updated_at AS updatedAt,version FROM frequencies WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 10000",
      )
      .bind(userId)
      .all()
  ).results;
  const frequencyMoods = (
    await db
      .prepare(
        "SELECT fm.frequency_id AS frequencyId,fm.mood_id AS moodId FROM frequency_moods fm JOIN frequencies f ON f.id=fm.frequency_id WHERE f.user_id=? ORDER BY fm.frequency_id LIMIT 30000",
      )
      .bind(userId)
      .all()
  ).results;
  const [resonances, savedTracks, blocks, reports] = await Promise.all([
    db
      .prepare(
        "SELECT frequency_id AS frequencyId,created_at AS createdAt FROM resonances WHERE user_id=? ORDER BY created_at DESC LIMIT 10000",
      )
      .bind(userId)
      .all(),
    db
      .prepare(
        "SELECT track_id AS trackId,created_at AS createdAt FROM saved_tracks WHERE user_id=? ORDER BY created_at DESC LIMIT 10000",
      )
      .bind(userId)
      .all(),
    db
      .prepare(
        "SELECT blocked_id AS blockedId,created_at AS createdAt FROM blocks WHERE blocker_id=? ORDER BY created_at DESC LIMIT 10000",
      )
      .bind(userId)
      .all(),
    db
      .prepare(
        "SELECT target_type AS targetType,target_id AS targetId,reason,status,created_at AS createdAt FROM reports WHERE reporter_id=? ORDER BY created_at DESC LIMIT 10000",
      )
      .bind(userId)
      .all(),
  ]);
  const collections = (
    await db
      .prepare(
        "SELECT id,title,visibility,created_at AS createdAt,updated_at AS updatedAt FROM collections WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 10000",
      )
      .bind(userId)
      .all()
  ).results;
  const collectionTracks = (
    await db
      .prepare(
        "SELECT ct.collection_id AS collectionId,ct.track_id AS trackId,ct.position,ct.added_at AS addedAt FROM collection_tracks ct JOIN collections c ON c.id=ct.collection_id WHERE c.user_id=? ORDER BY ct.collection_id,ct.position LIMIT 10000",
      )
      .bind(userId)
      .all()
  ).results;
  const songLetters = (
    await db
      .prepare(
        "SELECT id,track_id AS trackId,message,signed,created_at AS createdAt,expires_at AS expiresAt,revoked_at AS revokedAt FROM song_letters WHERE sender_id=? ORDER BY created_at DESC,id DESC LIMIT 10000",
      )
      .bind(userId)
      .all()
  ).results;
  const letterReports = (
    await db
      .prepare(
        "SELECT lr.letter_id AS letterId,lr.reason,lr.status,lr.created_at AS createdAt FROM letter_reports lr WHERE lr.reporter_id=? ORDER BY lr.created_at DESC LIMIT 10000",
      )
      .bind(userId)
      .all()
  ).results;
  return {
    exportedAt: new Date().toISOString(),
    user,
    frequencies,
    frequencyMoods,
    resonances: resonances.results,
    savedTracks: savedTracks.results,
    collections,
    collectionTracks,
    songLetters,
    letterReports,
    blocks: blocks.results,
    reports: reports.results,
  };
}

export async function deleteAccount(db: D1Database, userId: string) {
  const now = Date.now();
  await db.batch([
    db
      .prepare("UPDATE audit_logs SET actor_id=NULL WHERE actor_id=?")
      .bind(userId),
    db
      .prepare(
        "UPDATE audit_logs SET entity_id='deleted' WHERE entity_type='user' AND entity_id=?",
      )
      .bind(userId),
    db.prepare("DELETE FROM song_letters WHERE sender_id=?").bind(userId),
    db
      .prepare("UPDATE letter_reports SET reporter_id=NULL WHERE reporter_id=?")
      .bind(userId),
    db.prepare("DELETE FROM reports WHERE reporter_id=?").bind(userId),
    db
      .prepare("DELETE FROM blocks WHERE blocker_id=? OR blocked_id=?")
      .bind(userId, userId),
    db
      .prepare(
        "DELETE FROM resonances WHERE user_id=? OR frequency_id IN (SELECT id FROM frequencies WHERE user_id=?)",
      )
      .bind(userId, userId),
    db.prepare("DELETE FROM saved_tracks WHERE user_id=?").bind(userId),
    db.prepare("DELETE FROM collections WHERE user_id=?").bind(userId),
    db.prepare("DELETE FROM active_frequencies WHERE user_id=?").bind(userId),
    db.prepare("DELETE FROM frequencies WHERE user_id=?").bind(userId),
    db
      .prepare(
        "UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",
      )
      .bind(now, userId),
    db.prepare("DELETE FROM auth_accounts WHERE user_id=?").bind(userId),
    db.prepare("DELETE FROM user_preferences WHERE user_id=?").bind(userId),
    db
      .prepare(
        "UPDATE users SET username=NULL,display_name=NULL,email=NULL,country_code=NULL,deleted_at=? WHERE id=? AND deleted_at IS NULL",
      )
      .bind(now, userId),
  ]);
}

export type GoogleIdentity = {
  sub: string;
  email: string;
  name: string | null;
};
export async function finishGoogleSignIn(
  db: D1Database,
  identity: GoogleIdentity,
  session: Session | null,
) {
  const linked = await db
    .prepare(
      "SELECT user_id AS userId FROM auth_accounts WHERE provider='google' AND provider_account_id=? LIMIT 1",
    )
    .bind(identity.sub)
    .first<{ userId: string }>();
  if (linked && session && linked.userId !== session.userId)
    return { collision: true as const };
  if (!linked) {
    const emailOwner = await db
      .prepare(
        "SELECT id FROM users WHERE email=? AND deleted_at IS NULL LIMIT 1",
      )
      .bind(identity.email)
      .first<{ id: string }>();
    if (emailOwner && emailOwner.id !== session?.userId)
      return { collision: true as const };
  }
  const userId = linked?.userId ?? session?.userId ?? crypto.randomUUID();
  const now = Date.now();
  const token = randomToken();
  const csrf = randomToken();
  const statements: D1PreparedStatement[] = [];
  if (!linked && !session) {
    statements.push(
      db
        .prepare(
          "INSERT INTO users(id,role,email,display_name,created_at) VALUES(?,'user',?,?,?)",
        )
        .bind(userId, identity.email, identity.name, now),
    );
    statements.push(
      db
        .prepare("INSERT INTO user_preferences(user_id) VALUES(?)")
        .bind(userId),
    );
  } else if (!linked) {
    statements.push(
      db
        .prepare(
          "UPDATE users SET role='user',email=?,display_name=COALESCE(display_name,?) WHERE id=? AND role='guest'",
        )
        .bind(identity.email, identity.name, userId),
    );
  }
  if (!linked)
    statements.push(
      db
        .prepare(
          "INSERT INTO auth_accounts(id,user_id,provider,provider_account_id) VALUES(?,?,'google',?)",
        )
        .bind(crypto.randomUUID(), userId, identity.sub),
    );
  if (session)
    statements.push(
      db
        .prepare(
          "UPDATE sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL",
        )
        .bind(now, session.id),
    );
  statements.push(
    db
      .prepare(
        "INSERT INTO sessions(id,user_id,token_hash,csrf_hash,expires_at,created_at) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        userId,
        await sha256(token),
        await sha256(csrf),
        now + SESSION_MS,
        now,
      ),
  );
  try {
    await db.batch(statements);
  } catch {
    return { collision: true as const };
  }
  return { collision: false as const, token, userId };
}
