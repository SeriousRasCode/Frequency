import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import { current, mutation } from "./auth";
import { hasRole } from "../repositories/auth";
import { normalize } from "../repositories/catalog";
import { boundedJson, fail } from "../services/security";

export const admin = new Hono<{ Bindings: Bindings }>();
const id = z.uuid();
const reason = z.string().trim().min(3).max(300);
const translation = z
  .object({
    en: z.string().trim().min(1).max(80),
    am: z.string().trim().min(1).max(80),
    reason,
  })
  .strict();
const track = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    album: z.string().trim().max(200).nullable().optional(),
    status: z.enum(["active", "review", "removed"]).optional(),
    reason,
  })
  .strict()
  .refine(
    (v) =>
      v.title !== undefined || v.album !== undefined || v.status !== undefined,
  );
const resolution = z
  .object({ action: z.enum(["dismiss", "remove"]), reason })
  .strict();
const restriction = z
  .object({ restrictedUntil: z.number().int().positive().nullable(), reason })
  .strict();
type AdminContext = Parameters<typeof current>[0];

async function access(
  c: AdminContext,
  role: "moderator" | "admin",
  write = false,
) {
  const session = await current(c);
  if (!session)
    return {
      session: null,
      error: fail(c, 401, "UNAUTHENTICATED", "A session is required"),
    };
  if (!hasRole(session, role))
    return {
      session: null,
      error: fail(c, 403, "FORBIDDEN", "Staff access is required"),
    };
  const error = write ? await mutation(c, session) : null;
  return { session, error };
}
async function input<T extends z.ZodType>(
  c: AdminContext,
  schema: T,
): Promise<z.infer<T> | null> {
  try {
    const parsed = schema.safeParse(await boundedJson(c));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
function audit(
  c: AdminContext,
  actorId: string,
  action: string,
  entityType: string,
  entityId: string,
  why: string,
) {
  return c.env.DB.prepare(
    "INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,reason,created_at) VALUES(?,?,?,?,?,?,?)",
  ).bind(
    crypto.randomUUID(),
    actorId,
    action,
    entityType,
    entityId,
    why,
    Date.now(),
  );
}

admin.get("/admin/reports", async (c) => {
  const { session, error } = await access(c, "moderator");
  if (error) return error;
  const why = reason.safeParse(c.req.query("reason"));
  if (!why.success)
    return fail(
      c,
      400,
      "AUDIT_REASON_REQUIRED",
      "Give a reason for opening the queue",
    );
  const limit = z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .safeParse(c.req.query("limit") ?? 20);
  if (!limit.success) return fail(c, 400, "INVALID_INPUT", "Invalid page size");
  const rawCursor = c.req.query("cursor");
  let cursor: { createdAt: number; id: string } | null = null;
  if (rawCursor) {
    try {
      cursor = z
        .object({ createdAt: z.number().int().positive(), id })
        .parse(JSON.parse(atob(rawCursor)));
    } catch {
      return fail(c, 400, "INVALID_CURSOR", "Invalid queue cursor");
    }
  }
  const rows = await c.env.DB.prepare(
    `SELECT * FROM (
    SELECT 'frequency' AS type,r.id,r.target_id AS targetId,r.reason,r.created_at AS createdAt,f.thought AS content,t.title AS trackTitle
    FROM reports r JOIN frequencies f ON f.id=r.target_id JOIN tracks t ON t.id=f.track_id WHERE r.status='open'
    UNION ALL
    SELECT 'letter' AS type,r.id,r.letter_id AS targetId,r.reason,r.created_at AS createdAt,l.message AS content,t.title AS trackTitle
    FROM letter_reports r JOIN song_letters l ON l.id=r.letter_id JOIN tracks t ON t.id=l.track_id WHERE r.status='open'
  ) ${cursor ? "WHERE (createdAt<? OR (createdAt=? AND id<?))" : ""} ORDER BY createdAt DESC,id DESC LIMIT ?`,
  )
    .bind(
      ...(cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : []),
      limit.data + 1,
    )
    .all<{
      type: string;
      id: string;
      targetId: string;
      reason: string;
      createdAt: number;
      content: string | null;
      trackTitle: string;
    }>();
  await audit(
    c,
    session!.userId,
    "view_reports",
    "queue",
    "open",
    why.data,
  ).run();
  const page = rows.results.slice(0, limit.data);
  const last = page.at(-1);
  return c.json({
    success: true,
    data: {
      items: page,
      nextCursor:
        rows.results.length > limit.data && last
          ? btoa(JSON.stringify({ createdAt: last.createdAt, id: last.id }))
          : null,
    },
  });
});

admin.post("/admin/reports/:id/resolve", async (c) => {
  const { session, error } = await access(c, "moderator", true);
  if (error) return error;
  if (!id.safeParse(c.req.param("id")).success)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const body = await input(c, resolution);
  if (!body) return fail(c, 400, "INVALID_INPUT", "Invalid resolution");
  const type = z.enum(["frequency", "letter"]).safeParse(c.req.query("type"));
  if (!type.success)
    return fail(c, 400, "INVALID_INPUT", "Report type is required");
  const table = type.data === "frequency" ? "reports" : "letter_reports";
  const target = await c.env.DB.prepare(
    `SELECT ${type.data === "frequency" ? "target_id" : "letter_id"} AS id FROM ${table} WHERE id=? AND status='open'`,
  )
    .bind(c.req.param("id"))
    .first<{ id: string }>();
  if (!target) return fail(c, 404, "NOT_FOUND", "Resource not found");
  const statements = [
    c.env.DB.prepare(
      `UPDATE ${table} SET status=? WHERE id=? AND status='open'`,
    ).bind(
      body.action === "dismiss" ? "dismissed" : "reviewed",
      c.req.param("id"),
    ),
  ];
  if (body.action === "remove")
    statements.push(
      c.env.DB.prepare(
        type.data === "frequency"
          ? "UPDATE frequencies SET status='removed',updated_at=?,version=version+1 WHERE id=?"
          : "UPDATE song_letters SET revoked_at=COALESCE(revoked_at,?) WHERE id=?",
      ).bind(Date.now(), target.id),
    );
  if (body.action === "remove" && type.data === "frequency")
    statements.push(
      c.env.DB.prepare(
        "DELETE FROM active_frequencies WHERE frequency_id=?",
      ).bind(target.id),
    );
  statements.push(
    audit(
      c,
      session!.userId,
      `report_${body.action}`,
      type.data,
      target.id,
      body.reason,
    ),
  );
  await c.env.DB.batch(statements);
  return c.json({ success: true, data: { resolved: true } });
});

admin.patch("/admin/users/:id", async (c) => {
  const { session, error } = await access(c, "admin", true);
  if (error) return error;
  if (
    !id.safeParse(c.req.param("id")).success ||
    c.req.param("id") === session!.userId
  )
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const body = await input(c, restriction);
  if (
    !body ||
    (body.restrictedUntil !== null && body.restrictedUntil <= Date.now())
  )
    return fail(c, 400, "INVALID_INPUT", "Invalid restriction");
  const user = await c.env.DB.prepare(
    "SELECT role FROM users WHERE id=? AND deleted_at IS NULL",
  )
    .bind(c.req.param("id"))
    .first<{ role: string }>();
  if (!user || user.role === "admin" || user.role === "moderator")
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET restricted_until=? WHERE id=?").bind(
      body.restrictedUntil,
      c.req.param("id"),
    ),
    audit(
      c,
      session!.userId,
      "user_restriction",
      "user",
      c.req.param("id"),
      body.reason,
    ),
  ]);
  return c.json({
    success: true,
    data: { restrictedUntil: body.restrictedUntil },
  });
});

admin.get("/admin/tracks/review", async (c) => {
  const { error } = await access(c, "admin");
  if (error) return error;
  const rows = await c.env.DB.prepare(
    "SELECT id,title,album,status,created_at AS createdAt FROM tracks WHERE status='review' ORDER BY created_at DESC,id DESC LIMIT 50",
  ).all();
  return c.json({
    success: true,
    data: { items: rows.results, nextCursor: null },
  });
});
admin.patch("/admin/tracks/:id", async (c) => {
  const { session, error } = await access(c, "admin", true);
  if (error) return error;
  if (!id.safeParse(c.req.param("id")).success)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const body = await input(c, track);
  if (!body) return fail(c, 400, "INVALID_INPUT", "Invalid track correction");
  const existing = await c.env.DB.prepare(
    "SELECT title,album,status FROM tracks WHERE id=?",
  )
    .bind(c.req.param("id"))
    .first<{ title: string; album: string | null; status: string }>();
  if (!existing) return fail(c, 404, "NOT_FOUND", "Resource not found");
  const title = body.title ?? existing.title;
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE tracks SET title=?,normalized_title=?,album=?,status=? WHERE id=?",
    ).bind(
      title,
      normalize(title),
      body.album === undefined ? existing.album : body.album,
      body.status ?? existing.status,
      c.req.param("id"),
    ),
    audit(
      c,
      session!.userId,
      "track_correction",
      "track",
      c.req.param("id"),
      body.reason,
    ),
  ]);
  return c.json({ success: true, data: { updated: true } });
});

admin.post("/admin/tracks/merge", async (c) => {
  const { session, error } = await access(c, "admin", true);
  if (error) return error;
  const body = await input(
    c,
    z.object({ sourceId: id, targetId: id, reason }).strict(),
  );
  if (!body || body.sourceId === body.targetId)
    return fail(c, 400, "INVALID_INPUT", "Choose two different tracks");
  const rows = await c.env.DB.prepare(
    "SELECT id,status FROM tracks WHERE id IN (?,?)",
  )
    .bind(body.sourceId, body.targetId)
    .all<{ id: string; status: string }>();
  if (
    rows.results.length !== 2 ||
    rows.results.find((r) => r.id === body.targetId)?.status !== "active"
  )
    return fail(c, 404, "NOT_FOUND", "Track not found");
  // A referenced source needs a dedicated migration of all owner data. Do not silently
  // rewrite memories or duplicate private collection positions.
  for (const table of [
    "frequencies",
    "song_letters",
    "saved_tracks",
    "collection_tracks",
  ] as const) {
    const referenced = await c.env.DB.prepare(
      `SELECT 1 FROM ${table} WHERE track_id=? LIMIT 1`,
    )
      .bind(body.sourceId)
      .first();
    if (referenced)
      return fail(
        c,
        409,
        "TRACK_IN_USE",
        "This track has saved or shared history and cannot be merged here",
      );
  }
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM manual_track_keys WHERE track_id=?").bind(
      body.sourceId,
    ),
    c.env.DB.prepare("DELETE FROM track_links WHERE track_id=?").bind(
      body.sourceId,
    ),
    c.env.DB.prepare("DELETE FROM track_provider_ids WHERE track_id=?").bind(
      body.sourceId,
    ),
    c.env.DB.prepare("DELETE FROM track_genres WHERE track_id=?").bind(
      body.sourceId,
    ),
    c.env.DB.prepare("DELETE FROM track_artists WHERE track_id=?").bind(
      body.sourceId,
    ),
    c.env.DB.prepare("UPDATE tracks SET status='removed' WHERE id=?").bind(
      body.sourceId,
    ),
    audit(
      c,
      session!.userId,
      "track_merge",
      "track",
      body.sourceId,
      `${body.reason} → ${body.targetId}`,
    ),
  ]);
  return c.json({ success: true, data: { merged: true } });
});

for (const kind of ["moods", "genres"] as const) {
  admin.put(`/admin/${kind}/:id`, async (c) => {
    const { session, error } = await access(c, "admin", true);
    if (error) return error;
    if (!/^[a-z0-9_-]{1,64}$/.test(c.req.param("id")))
      return fail(c, 404, "NOT_FOUND", "Resource not found");
    const body = await input(c, translation);
    if (!body) return fail(c, 400, "INVALID_INPUT", "Invalid translations");
    const table = kind === "moods" ? "mood_translations" : "genre_translations";
    const key = kind === "moods" ? "mood_id" : "genre_id";
    const exists = await c.env.DB.prepare(`SELECT 1 FROM ${kind} WHERE id=?`)
      .bind(c.req.param("id"))
      .first();
    if (!exists) return fail(c, 404, "NOT_FOUND", "Resource not found");
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO ${table}(${key},locale,label) VALUES(?,'en',?) ON CONFLICT(${key},locale) DO UPDATE SET label=excluded.label`,
      ).bind(c.req.param("id"), body.en),
      c.env.DB.prepare(
        `INSERT INTO ${table}(${key},locale,label) VALUES(?,'am',?) ON CONFLICT(${key},locale) DO UPDATE SET label=excluded.label`,
      ).bind(c.req.param("id"), body.am),
      audit(
        c,
        session!.userId,
        "translation",
        kind,
        c.req.param("id"),
        body.reason,
      ),
    ]);
    return c.json({ success: true, data: { updated: true } });
  });
}

admin.get("/admin/analytics", async (c) => {
  const { error } = await access(c, "admin");
  if (error) return error;
  const rows = await c.env.DB.batch([
    c.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL",
    ),
    c.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM frequencies WHERE created_at>=?",
    ).bind(Date.now() - 86400000),
    c.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM reports WHERE status='open'",
    ),
    c.env.DB.prepare(
      "SELECT COUNT(*) AS count FROM letter_reports WHERE status='open'",
    ),
    c.env.DB.prepare(
      "SELECT provider,next_allowed_at AS nextAllowedAt FROM provider_rate_gate LIMIT 20",
    ),
  ]);
  return c.json({
    success: true,
    data: {
      source: "database",
      windowHours: 24,
      accounts: rows[0]?.results[0],
      frequencyWrites: rows[1]?.results[0],
      openFrequencyReports: rows[2]?.results[0],
      openLetterReports: rows[3]?.results[0],
      providerGates: rows[4]?.results ?? [],
      providerRequests: "disabled",
      workerUsage: "unavailable locally",
    },
  });
});
