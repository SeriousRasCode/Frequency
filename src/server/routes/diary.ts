import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import { current, mutation } from "./auth";
import { boundedJson, fail } from "../services/security";
import { validDate, validTimezone } from "../services/calendar";
import { diaryPage, monthSummary } from "../repositories/diary";
import { trackById } from "../repositories/catalog";

export const diary = new Hono<{ Bindings: Bindings }>();
const uuid = z.uuid();
const filterSchema = z
  .object({
    from: z.string().refine(validDate).optional(),
    to: z.string().refine(validDate).optional(),
    moodId: z
      .string()
      .regex(/^[a-z0-9_-]{1,64}$/)
      .optional(),
    trackId: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().max(256).optional(),
  })
  .strict();
const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .refine(
    (value) =>
      Number(value.slice(0, 4)) >= 1000 && Number(value.slice(0, 4)) < 9999,
  );
async function zone(db: D1Database, userId: string) {
  const row = await db
    .prepare("SELECT timezone FROM user_preferences WHERE user_id=?")
    .bind(userId)
    .first<{ timezone: string }>();
  return row?.timezone && validTimezone(row.timezone) ? row.timezone : "UTC";
}
function cursor(value: string) {
  try {
    return z
      .object({ createdAt: z.number().int().nonnegative(), id: uuid })
      .parse(JSON.parse(atob(value)));
  } catch {
    return null;
  }
}
diary.get("/diary", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  const parsed = filterSchema.safeParse(
    Object.fromEntries(new URL(c.req.url).searchParams),
  );
  if (
    !parsed.success ||
    (parsed.data.from && parsed.data.to && parsed.data.from > parsed.data.to)
  )
    return fail(c, 400, "INVALID_INPUT", "Invalid diary filters");
  const { limit, cursor: raw, ...filters } = parsed.data;
  const position = raw ? cursor(raw) : undefined;
  if (raw && !position)
    return fail(c, 400, "INVALID_CURSOR", "Invalid diary cursor");
  return c.json({
    success: true,
    data: await diaryPage(
      c.env.DB,
      session.userId,
      await zone(c.env.DB, session.userId),
      filters,
      limit,
      position ?? undefined,
    ),
  });
});
for (const path of ["/diary/calendar", "/diary/insights"]) {
  diary.get(path, async (c) => {
    const session = await current(c);
    if (!session)
      return fail(c, 401, "UNAUTHENTICATED", "A session is required");
    const month = monthSchema.safeParse(c.req.query("month"));
    if (!month.success) return fail(c, 400, "INVALID_INPUT", "Invalid month");
    const timezone = await zone(c.env.DB, session.userId);
    return c.json({
      success: true,
      data: await monthSummary(c.env.DB, session.userId, timezone, month.data),
    });
  });
}
const title = z.object({ title: z.string().trim().min(1).max(100) }).strict();
const add = z.object({ trackId: uuid }).strict();
const order = z
  .object({
    trackIds: z
      .array(uuid)
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict();
async function body<T extends z.ZodType>(
  c: Parameters<typeof current>[0],
  schema: T,
): Promise<z.ZodSafeParseResult<z.output<T>> | null> {
  try {
    return schema.safeParse(await boundedJson(c));
  } catch {
    return null;
  }
}
async function owned(db: D1Database, userId: string, id: string) {
  if (!uuid.safeParse(id).success) return false;
  return Boolean(
    await db
      .prepare("SELECT 1 FROM collections WHERE id=? AND user_id=?")
      .bind(id, userId)
      .first(),
  );
}
async function collectionDto(db: D1Database, id: string) {
  const row = await db
    .prepare(
      "SELECT id,title,visibility,created_at AS createdAt,updated_at AS updatedAt FROM collections WHERE id=?",
    )
    .bind(id)
    .first<{
      id: string;
      title: string;
      visibility: string;
      createdAt: number;
      updatedAt: number;
    }>();
  const entries = (
    await db
      .prepare(
        "SELECT track_id AS id,position FROM collection_tracks WHERE collection_id=? ORDER BY position LIMIT 100",
      )
      .bind(id)
      .all<{ id: string; position: number }>()
  ).results;
  const tracks = await Promise.all(
    entries.map(async (entry) => ({
      position: entry.position,
      track: await trackById(db, entry.id),
    })),
  );
  return { ...row, tracks };
}
diary.get("/collections", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  const rows = (
    await c.env.DB.prepare(
      "SELECT id FROM collections WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 50",
    )
      .bind(session.userId)
      .all<{ id: string }>()
  ).results;
  return c.json({
    success: true,
    data: {
      items: await Promise.all(
        rows.map((row) => collectionDto(c.env.DB, row.id)),
      ),
      nextCursor: null,
    },
  });
});
diary.post("/collections", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  const parsed = await body(c, title);
  if (!parsed?.success)
    return fail(c, 400, "INVALID_INPUT", "Invalid collection title");
  const id = crypto.randomUUID(),
    now = Date.now();
  const inserted = await c.env.DB.prepare(
    "INSERT INTO collections(id,user_id,title,created_at,updated_at) SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM collections WHERE user_id=?)<50 RETURNING id",
  )
    .bind(id, session!.userId, parsed.data.title, now, now, session!.userId)
    .first();
  if (!inserted) return fail(c, 409, "CONFLICT", "Collection limit reached");
  return c.json(
    { success: true, data: await collectionDto(c.env.DB, id) },
    201,
  );
});
diary.patch("/collections/:id", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  const parsed = await body(c, title);
  if (!parsed?.success)
    return fail(c, 400, "INVALID_INPUT", "Invalid collection title");
  if (!(await owned(c.env.DB, session!.userId, c.req.param("id"))))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  await c.env.DB.prepare(
    "UPDATE collections SET title=?,updated_at=? WHERE id=? AND user_id=?",
  )
    .bind(parsed.data.title, Date.now(), c.req.param("id"), session!.userId)
    .run();
  return c.json({
    success: true,
    data: await collectionDto(c.env.DB, c.req.param("id")),
  });
});
diary.delete("/collections/:id", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (!(await owned(c.env.DB, session!.userId, c.req.param("id"))))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  await c.env.DB.prepare("DELETE FROM collections WHERE id=? AND user_id=?")
    .bind(c.req.param("id"), session!.userId)
    .run();
  return c.json({ success: true, data: { deleted: true } });
});
diary.post("/collections/:id/tracks", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  const parsed = await body(c, add);
  if (!parsed?.success) return fail(c, 400, "INVALID_INPUT", "Invalid song");
  if (!(await owned(c.env.DB, session!.userId, c.req.param("id"))))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  if (!(await trackById(c.env.DB, parsed.data.trackId)))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const already = await c.env.DB.prepare(
    "SELECT 1 FROM collection_tracks WHERE collection_id=? AND track_id=?",
  )
    .bind(c.req.param("id"), parsed.data.trackId)
    .first();
  if (already)
    return c.json({
      success: true,
      data: await collectionDto(c.env.DB, c.req.param("id")),
    });
  try {
    const inserted = await c.env.DB.prepare(
      "INSERT OR IGNORE INTO collection_tracks(collection_id,track_id,position,added_at) SELECT ?,?,COALESCE(MAX(position)+1,0),? FROM collection_tracks WHERE collection_id=? HAVING count(*)<100",
    )
      .bind(
        c.req.param("id"),
        parsed.data.trackId,
        Date.now(),
        c.req.param("id"),
      )
      .run();
    if (!inserted.meta.changes)
      return fail(c, 409, "CONFLICT", "Collection limit reached or changed");
  } catch {
    return fail(c, 409, "CONFLICT", "Collection changed. Try again");
  }
  return c.json({
    success: true,
    data: await collectionDto(c.env.DB, c.req.param("id")),
  });
});
diary.delete("/collections/:id/tracks/:trackId", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (
    !(await owned(c.env.DB, session!.userId, c.req.param("id"))) ||
    !uuid.safeParse(c.req.param("trackId")).success
  )
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  await c.env.DB.prepare(
    "DELETE FROM collection_tracks WHERE collection_id=? AND track_id=?",
  )
    .bind(c.req.param("id"), c.req.param("trackId"))
    .run();
  return c.json({
    success: true,
    data: await collectionDto(c.env.DB, c.req.param("id")),
  });
});
diary.put("/collections/:id/order", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  const parsed = await body(c, order);
  if (!parsed?.success)
    return fail(c, 400, "INVALID_INPUT", "Invalid song order");
  if (!(await owned(c.env.DB, session!.userId, c.req.param("id"))))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const existing = (
    await c.env.DB.prepare(
      "SELECT track_id AS id,added_at AS addedAt FROM collection_tracks WHERE collection_id=? ORDER BY position LIMIT 100",
    )
      .bind(c.req.param("id"))
      .all<{ id: string; addedAt: number }>()
  ).results;
  if (
    existing.length !== parsed.data.trackIds.length ||
    existing.some((row) => !parsed.data.trackIds.includes(row.id))
  )
    return fail(c, 409, "CONFLICT", "Collection changed. Reload and try again");
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO collection_write_guard(value) SELECT CASE WHEN count(*)=? THEN 1 ELSE 0 END FROM collection_tracks WHERE collection_id=?",
      ).bind(existing.length, c.req.param("id")),
      c.env.DB.prepare("DELETE FROM collection_write_guard"),
      c.env.DB.prepare(
        "DELETE FROM collection_tracks WHERE collection_id=?",
      ).bind(c.req.param("id")),
      ...parsed.data.trackIds.map((id, position) =>
        c.env.DB.prepare(
          "INSERT INTO collection_tracks(collection_id,track_id,position,added_at) VALUES(?,?,?,?)",
        ).bind(
          c.req.param("id"),
          id,
          position,
          existing.find((row) => row.id === id)!.addedAt,
        ),
      ),
      c.env.DB.prepare(
        "UPDATE collections SET updated_at=? WHERE id=? AND user_id=?",
      ).bind(Date.now(), c.req.param("id"), session!.userId),
    ]);
  } catch {
    return fail(c, 409, "CONFLICT", "Collection changed. Reload and try again");
  }
  return c.json({
    success: true,
    data: await collectionDto(c.env.DB, c.req.param("id")),
  });
});
