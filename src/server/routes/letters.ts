import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import { current, mutation } from "./auth";
import { boundedJson, fail, sameOrigin, sha256 } from "../services/security";
import { takeRateLimit } from "../repositories/auth";
import { trackById } from "../repositories/catalog";
import {
  createLetter,
  letterDto,
  letterFromToken,
} from "../repositories/letters";

export const letters = new Hono<{ Bindings: Bindings }>();
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const uuid = z.uuid();
const input = z
  .object({
    trackId: uuid,
    message: z
      .string()
      .refine((v) => [...v].length <= 500)
      .optional(),
    signed: z.boolean().default(false),
    expiryDays: z.union([z.literal(1), z.literal(7), z.literal(30)]).default(7),
  })
  .strict();
const reason = z
  .object({ reason: z.enum(["spam", "harassment", "hate", "other"]) })
  .strict();
letters.post("/letters", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (session!.role === "guest")
    return fail(
      c,
      403,
      "UPGRADE_REQUIRED",
      "Connect Google before creating letters",
    );
  let parsed;
  try {
    parsed = input.safeParse(await boundedJson(c));
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!parsed.success)
    return fail(c, 400, "INVALID_INPUT", "Invalid letter details");
  if (!(await trackById(c.env.DB, parsed.data.trackId)))
    return fail(c, 400, "INVALID_REFERENCE", "Select an available song");
  const key = c.req.header("Idempotency-Key") ?? null;
  if (key && !/^[A-Za-z0-9_-]{16,128}$/.test(key))
    return fail(c, 400, "INVALID_INPUT", "Invalid idempotency key");
  const hash = key ? await sha256(JSON.stringify(parsed.data)) : null;
  if (key) {
    const prior = await c.env.DB.prepare(
      "SELECT id FROM song_letters WHERE sender_id=? AND idempotency_key=?",
    )
      .bind(session!.userId, key)
      .first();
    if (prior)
      return fail(
        c,
        409,
        "IDEMPOTENCY_CONFLICT",
        "Letter link was already issued; create a new letter for a new link",
      );
  }
  if (
    !(await takeRateLimit(
      c.env.DB,
      `letter:${await sha256(session!.userId)}`,
      5,
      3_600_000,
    ))
  ) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  const made = await createLetter(
    c.env.DB,
    session!.userId,
    parsed.data,
    key,
    hash,
  );
  if (made.status === "conflict")
    return fail(
      c,
      409,
      "IDEMPOTENCY_CONFLICT",
      "Letter link was already issued; create a new letter for a new link",
    );
  return c.json(
    {
      success: true,
      data: {
        id: made.id,
        url: `${new URL(c.req.url).origin}/letter/${made.token}`,
        expiresAt: made.expiresAt,
      },
    },
    201,
  );
});
letters.get("/me/letters", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  const limit = z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .safeParse(c.req.query("limit") ?? 20);
  if (!limit.success) return fail(c, 400, "INVALID_INPUT", "Invalid page size");
  const cursor = c.req.query("cursor");
  let position: { createdAt: number; id: string } | null = null;
  if (cursor) {
    try {
      position = z
        .object({ createdAt: z.number().int().positive(), id: uuid })
        .parse(JSON.parse(atob(cursor)));
    } catch {
      return fail(c, 400, "INVALID_CURSOR", "Invalid cursor");
    }
  }
  const rows = await c.env.DB.prepare(
    `SELECT id,track_id AS trackId,signed,created_at AS createdAt,expires_at AS expiresAt,revoked_at AS revokedAt FROM song_letters WHERE sender_id=? ${position ? "AND (created_at<? OR (created_at=? AND id<?))" : ""} ORDER BY created_at DESC,id DESC LIMIT ?`,
  )
    .bind(
      session.userId,
      ...(position
        ? [position.createdAt, position.createdAt, position.id]
        : []),
      limit.data + 1,
    )
    .all<{
      id: string;
      trackId: string;
      signed: number;
      createdAt: number;
      expiresAt: number;
      revokedAt: number | null;
    }>();
  const page = rows.results.slice(0, limit.data);
  const items = await Promise.all(
    page.map(async (row) => ({
      ...row,
      track: await trackById(c.env.DB, row.trackId),
    })),
  );
  const last = page.at(-1);
  return c.json({
    success: true,
    data: {
      items,
      nextCursor:
        rows.results.length > limit.data && last
          ? btoa(JSON.stringify({ createdAt: last.createdAt, id: last.id }))
          : null,
    },
  });
});
letters.delete("/letters/:id", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (!uuid.safeParse(c.req.param("id")).success)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const result = await c.env.DB.prepare(
    "UPDATE song_letters SET revoked_at=COALESCE(revoked_at,?) WHERE id=? AND sender_id=?",
  )
    .bind(Date.now(), c.req.param("id"), session!.userId)
    .run();
  if (!result.meta.changes)
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  return c.json({ success: true, data: { revoked: true } });
});
letters.get("/letters/:token", async (c) => {
  const token = c.req.param("token");
  if (!tokenPattern.test(token))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const row = await letterFromToken(c.env.DB, token);
  if (!row) return fail(c, 404, "NOT_FOUND", "Resource not found");
  return c.json({ success: true, data: await letterDto(c.env.DB, row) });
});
letters.post("/letters/:token/report", async (c) => {
  if (!sameOrigin(c.req.raw))
    return fail(c, 403, "BAD_ORIGIN", "Request origin is not allowed");
  const token = c.req.param("token");
  if (!tokenPattern.test(token))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  const row = await letterFromToken(c.env.DB, token);
  if (!row) return fail(c, 404, "NOT_FOUND", "Resource not found");
  let parsed;
  try {
    parsed = reason.safeParse(await boundedJson(c));
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!parsed.success)
    return fail(c, 400, "INVALID_INPUT", "Invalid report reason");
  const local = ["localhost", "127.0.0.1"].includes(
    new URL(c.req.url).hostname,
  );
  const ip = c.req.header("CF-Connecting-IP") ?? (local ? "local" : null);
  if (!ip || (!c.env.RATE_LIMIT_SECRET && !local))
    return fail(
      c,
      503,
      "RATE_LIMIT_UNAVAILABLE",
      "Reporting is temporarily unavailable",
    );
  const bucket = await sha256(
    `${c.env.RATE_LIMIT_SECRET ?? "local"}:${new Date().toISOString().slice(0, 10)}:${ip}`,
  );
  if (
    !(await takeRateLimit(c.env.DB, `letter-report:${bucket}`, 10, 3_600_000))
  ) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  const session = await current(c);
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO letter_reports(id,letter_id,reporter_id,reason,created_at,network_bucket) VALUES(?,?,?,?,?,?)",
  )
    .bind(
      crypto.randomUUID(),
      row.id,
      session?.userId ?? null,
      parsed.data.reason,
      Date.now(),
      bucket,
    )
    .run();
  return c.json({ success: true, data: { reported: true } });
});
