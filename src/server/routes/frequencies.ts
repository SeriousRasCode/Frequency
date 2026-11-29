import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import { current, mutation } from "./auth";
import { boundedJson, fail, sha256 } from "../services/security";
import { takeRateLimit } from "../repositories/auth";
import { accessible } from "../repositories/discovery";
import {
  activeFor,
  byId,
  frequencyDto,
  publish,
  removeFrequency,
  updateFrequency,
  validReferences,
} from "../repositories/frequencies";

export const frequencies = new Hono<{ Bindings: Bindings }>();
const uuid = z.uuid();
const moods = z
  .array(z.string().regex(/^[a-z0-9_-]{1,64}$/))
  .min(1)
  .max(3)
  .refine((ids) => new Set(ids).size === ids.length);
const thought = z.string().refine((value) => [...value].length <= 300);
const visibility = z.enum(["public", "anonymous", "private"]);
const create = z
  .object({
    trackId: uuid,
    moodIds: moods,
    thought: thought.optional(),
    visibility: visibility.default("anonymous"),
  })
  .strict();
const edit = z
  .object({
    moodIds: moods.optional(),
    thought: thought.nullable().optional(),
    visibility: visibility.optional(),
    privateNote: z
      .string()
      .refine((value) => [...value].length <= 2000)
      .nullable()
      .optional(),
    version: z.number().int().positive(),
  })
  .strict();

frequencies.post("/frequencies", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  let parsed;
  try {
    parsed = create.safeParse(await boundedJson(c));
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!parsed.success)
    return fail(c, 400, "INVALID_INPUT", "Invalid frequency details");
  if (parsed.data.visibility === "public" && session!.role === "guest")
    return fail(
      c,
      403,
      "UPGRADE_REQUIRED",
      "Connect Google before publishing with your name",
    );
  if (
    !(await validReferences(c.env.DB, parsed.data.trackId, parsed.data.moodIds))
  )
    return fail(
      c,
      400,
      "INVALID_REFERENCE",
      "Select an available song and moods",
    );
  const key = c.req.header("Idempotency-Key") ?? null;
  if (key !== null && !/^[A-Za-z0-9_-]{16,128}$/.test(key))
    return fail(c, 400, "INVALID_INPUT", "Invalid idempotency key");
  const hash = key ? await sha256(JSON.stringify(parsed.data)) : null;
  if (key) {
    const existing = await c.env.DB.prepare(
      "SELECT id,request_hash AS requestHash FROM frequencies WHERE user_id=? AND idempotency_key=? LIMIT 1",
    )
      .bind(session!.userId, key)
      .first<{ id: string; requestHash: string }>();
    if (existing) {
      if (existing.requestHash !== hash)
        return fail(
          c,
          409,
          "IDEMPOTENCY_CONFLICT",
          "This key was used for another request",
        );
      const row = await byId(c.env.DB, existing.id);
      return c.json({
        success: true,
        data: await frequencyDto(c.env.DB, row!, true),
      });
    }
  }
  if (
    !(await takeRateLimit(
      c.env.DB,
      `publish:${await sha256(session!.userId)}`,
      10,
      60 * 60 * 1000,
    ))
  ) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  const result = await publish(
    c.env.DB,
    session!.userId,
    parsed.data,
    key,
    hash,
  );
  if (result.conflict)
    return fail(
      c,
      409,
      "IDEMPOTENCY_CONFLICT",
      "This key was used for another request",
    );
  return c.json(
    { success: true, data: await frequencyDto(c.env.DB, result.row, true) },
    result.replay ? 200 : 201,
  );
});
frequencies.get("/frequencies/active", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  const row = await activeFor(c.env.DB, session.userId);
  return c.json({
    success: true,
    data: row ? await frequencyDto(c.env.DB, row, true) : null,
  });
});
frequencies.get("/frequencies/:id", async (c) => {
  if (!uuid.safeParse(c.req.param("id")).success)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const row = await byId(c.env.DB, c.req.param("id"));
  const session = await current(c);
  if (!row || row.status === "removed")
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const owner = session?.userId === row.userId;
  if (!owner && !(await accessible(c.env.DB, row.id, session?.userId ?? null)))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  return c.json({
    success: true,
    data: await frequencyDto(c.env.DB, row, owner),
  });
});
frequencies.patch("/frequencies/:id", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (!uuid.safeParse(c.req.param("id")).success)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  let parsed;
  try {
    parsed = edit.safeParse(await boundedJson(c));
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!parsed.success || Object.keys(parsed.data).length === 1)
    return fail(c, 400, "INVALID_INPUT", "Invalid frequency details");
  if (parsed.data.visibility === "public" && session!.role === "guest")
    return fail(
      c,
      403,
      "UPGRADE_REQUIRED",
      "Connect Google before publishing with your name",
    );
  if (
    parsed.data.moodIds &&
    !(await validReferences(
      c.env.DB,
      (await byId(c.env.DB, c.req.param("id")))?.trackId ?? "",
      parsed.data.moodIds,
    ))
  )
    return fail(c, 400, "INVALID_REFERENCE", "Select available moods");
  const result = await updateFrequency(
    c.env.DB,
    c.req.param("id"),
    session!.userId,
    parsed.data.version,
    parsed.data,
  );
  if (result === "missing")
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  if (result === "conflict")
    return fail(
      c,
      409,
      "VERSION_CONFLICT",
      "This frequency changed. Reload and try again",
    );
  return c.json({
    success: true,
    data: await frequencyDto(c.env.DB, result, true),
  });
});
frequencies.delete("/frequencies/:id", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (
    !uuid.safeParse(c.req.param("id")).success ||
    !(await removeFrequency(c.env.DB, c.req.param("id"), session!.userId))
  )
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  return c.json({ success: true, data: { deleted: true } });
});
