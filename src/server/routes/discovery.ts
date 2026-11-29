import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import { current, mutation } from "./auth";
import { boundedJson, fail } from "../services/security";
import { accessible, discover } from "../repositories/discovery";
import { trackById } from "../repositories/catalog";
import { takeRateLimit } from "../repositories/auth";

export const discovery = new Hono<{ Bindings: Bindings }>();
const uuid = z.uuid();
const taxId = z.string().regex(/^[a-z0-9_-]{1,64}$/);
const query = z.object({
  moodId: taxId.optional(),
  genreId: taxId.optional(),
  trackId: uuid.optional(),
  artistId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(512).optional(),
});
const cursorSchema = z.object({
  snapshot: z.number().int().positive(),
  offset: z.number().int().min(0).max(200),
  filters: z.object({
    moodId: taxId.optional(),
    genreId: taxId.optional(),
    trackId: uuid.optional(),
    artistId: uuid.optional(),
  }),
});
function decode(value: string) {
  try {
    return cursorSchema.parse(JSON.parse(atob(value)));
  } catch {
    return null;
  }
}
discovery.get("/discover", async (c) => {
  const parsed = query.safeParse(
    Object.fromEntries(new URL(c.req.url).searchParams),
  );
  if (!parsed.success)
    return fail(c, 400, "INVALID_INPUT", "Invalid discovery filters");
  const { cursor, limit, ...filters } = parsed.data;
  const position = cursor
    ? decode(cursor)
    : { snapshot: Date.now(), offset: 0, filters };
  if (
    !position ||
    JSON.stringify(position.filters) !== JSON.stringify(filters) ||
    position.snapshot > Date.now() ||
    position.snapshot < Date.now() - 86_400_000
  )
    return fail(c, 400, "INVALID_CURSOR", "Invalid discovery cursor");
  const session = await current(c);
  const page = await discover(
    c.env.DB,
    session?.userId ?? null,
    filters,
    position.snapshot,
    position.offset,
    limit,
  );
  return c.json({
    success: true,
    data: {
      items: page.items,
      nextCursor:
        page.nextOffset === null
          ? null
          : btoa(
              JSON.stringify({
                snapshot: position.snapshot,
                offset: page.nextOffset,
                filters,
              }),
            ),
    },
  });
});
for (const [kind, field] of [
  ["mood", "moodId"],
  ["genre", "genreId"],
] as const) {
  discovery.get(`/discover/${kind}/:id`, async (c) => {
    if (!taxId.safeParse(c.req.param("id")).success)
      return fail(c, 404, "NOT_FOUND", "Resource not found");
    const url = new URL(c.req.url);
    url.pathname = "/discover";
    url.searchParams.set(field, c.req.param("id"));
    return discovery.fetch(new Request(url, c.req.raw), c.env);
  });
}
discovery.put("/frequencies/:id/resonate", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (
    !uuid.safeParse(c.req.param("id")).success ||
    !(await accessible(c.env.DB, c.req.param("id"), session!.userId))
  )
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO resonances(user_id,frequency_id,created_at) VALUES(?,?,?)",
  )
    .bind(session!.userId, c.req.param("id"), Date.now())
    .run();
  return c.json({ success: true, data: { resonated: true } });
});
discovery.delete("/frequencies/:id/resonate", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (!uuid.safeParse(c.req.param("id")).success)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  await c.env.DB.prepare(
    "DELETE FROM resonances WHERE user_id=? AND frequency_id=?",
  )
    .bind(session!.userId, c.req.param("id"))
    .run();
  return c.json({ success: true, data: { resonated: false } });
});
discovery.get("/saved-tracks", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  const limit = z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .safeParse(c.req.query("limit") ?? 20);
  if (!limit.success) return fail(c, 400, "INVALID_INPUT", "Invalid page size");
  const rawCursor = c.req.query("cursor");
  let position: { createdAt: number; id: string } | null = null;
  if (rawCursor) {
    try {
      position = z
        .object({ createdAt: z.number().int().positive(), id: uuid })
        .parse(JSON.parse(atob(rawCursor)));
    } catch {
      return fail(c, 400, "INVALID_CURSOR", "Invalid saved songs cursor");
    }
  }
  const rows = await c.env.DB.prepare(
    `SELECT track_id AS id,created_at AS createdAt FROM saved_tracks WHERE user_id=? ${position ? "AND (created_at<? OR (created_at=? AND track_id<?))" : ""} ORDER BY created_at DESC,track_id DESC LIMIT ?`,
  )
    .bind(
      session.userId,
      ...(position
        ? [position.createdAt, position.createdAt, position.id]
        : []),
      limit.data + 1,
    )
    .all<{ id: string; createdAt: number }>();
  const page = rows.results.slice(0, limit.data);
  const items = (
    await Promise.all(page.map((r) => trackById(c.env.DB, r.id)))
  ).filter((v): v is NonNullable<typeof v> => v !== null);
  const last = page.at(-1);
  return c.json({
    success: true,
    data: {
      items,
      nextCursor:
        rows.results.length > limit.data && last
          ? btoa(JSON.stringify(last))
          : null,
    },
  });
});
discovery.put("/saved-tracks/:id", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (
    !uuid.safeParse(c.req.param("id")).success ||
    !(await trackById(c.env.DB, c.req.param("id")))
  )
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO saved_tracks(user_id,track_id,created_at) VALUES(?,?,?)",
  )
    .bind(session!.userId, c.req.param("id"), Date.now())
    .run();
  return c.json({ success: true, data: { saved: true } });
});
discovery.delete("/saved-tracks/:id", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (!uuid.safeParse(c.req.param("id")).success)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  await c.env.DB.prepare(
    "DELETE FROM saved_tracks WHERE user_id=? AND track_id=?",
  )
    .bind(session!.userId, c.req.param("id"))
    .run();
  return c.json({ success: true, data: { saved: false } });
});
const report = z
  .object({
    targetType: z.literal("frequency"),
    targetId: uuid,
    reason: z.enum(["spam", "harassment", "hate", "other"]),
  })
  .strict();
discovery.post("/reports", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  let input: unknown;
  try {
    input = await boundedJson(c);
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  const parsed = report.safeParse(input);
  if (
    !parsed.success ||
    !(await accessible(c.env.DB, parsed.data.targetId, session!.userId))
  )
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  if (
    !(await takeRateLimit(c.env.DB, `report:${session!.userId}`, 20, 3_600_000))
  ) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES(?,?,?,?,?,?)",
  )
    .bind(
      crypto.randomUUID(),
      session!.userId,
      "frequency",
      parsed.data.targetId,
      parsed.data.reason,
      Date.now(),
    )
    .run();
  return c.json({ success: true, data: { reported: true } });
});
async function block(
  c: Parameters<typeof current>[0],
  targetId: string,
  remove: boolean,
) {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (!uuid.safeParse(targetId).success || targetId === session!.userId)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  if (remove)
    await c.env.DB.prepare(
      "DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?",
    )
      .bind(session!.userId, targetId)
      .run();
  else {
    const user = await c.env.DB.prepare(
      "SELECT 1 FROM users WHERE id=? AND deleted_at IS NULL",
    )
      .bind(targetId)
      .first();
    if (!user) return fail(c, 404, "NOT_FOUND", "Resource not found");
    if (
      !(await takeRateLimit(
        c.env.DB,
        `block:${session!.userId}`,
        30,
        3_600_000,
      ))
    ) {
      c.header("Retry-After", "3600");
      return fail(c, 429, "RATE_LIMITED", "Try again later");
    }
    await c.env.DB.prepare(
      "INSERT OR IGNORE INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)",
    )
      .bind(session!.userId, targetId, Date.now())
      .run();
  }
  return c.json({ success: true, data: { blocked: !remove } });
}
discovery.put("/blocks/:id", (c) => block(c, c.req.param("id"), false));
discovery.delete("/blocks/:id", (c) => block(c, c.req.param("id"), true));
discovery.post("/frequencies/:id/block-author", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (!uuid.safeParse(c.req.param("id")).success)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const row = await accessible(c.env.DB, c.req.param("id"), session!.userId);
  if (!row) return fail(c, 404, "NOT_FOUND", "Resource not found");
  if (
    !(await takeRateLimit(c.env.DB, `block:${session!.userId}`, 30, 3_600_000))
  ) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)",
  )
    .bind(session!.userId, row.userId, Date.now())
    .run();
  return c.json({ success: true, data: { blocked: true } });
});
