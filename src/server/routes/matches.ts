import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import { current, mutation } from "./auth";
import { takeRateLimit } from "../repositories/auth";
import {
  createMatch,
  joinMatch,
  matchByToken,
  participants,
  questionDto,
  questionsForVersion,
  resultForMatch,
  revokeConsent,
  submitAnswers,
} from "../repositories/matches";
import { boundedJson, fail, sha256 } from "../services/security";

export const matches = new Hono<{ Bindings: Bindings }>();
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const submission = z
  .object({
    version: z.literal(1),
    consent: z.literal(true),
    answers: z
      .array(
        z.object({ questionId: z.string(), answerId: z.string() }).strict(),
      )
      .length(12),
  })
  .strict();
async function lookup(c: Parameters<typeof current>[0]) {
  const token = c.req.param("token");
  if (!token || !tokenPattern.test(token)) return null;
  return matchByToken(c.env.DB, token);
}

matches.post("/matches", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (session!.role === "guest")
    return fail(c, 403, "UPGRADE_REQUIRED", "Connect Google to create a match");
  const key = c.req.header("Idempotency-Key") ?? null;
  if (key && !/^[A-Za-z0-9_-]{16,128}$/.test(key))
    return fail(c, 400, "INVALID_INPUT", "Invalid idempotency key");
  if (key) {
    const prior = await c.env.DB.prepare(
      "SELECT id FROM matches WHERE creator_id=? AND idempotency_key=?",
    )
      .bind(session!.userId, key)
      .first();
    if (prior)
      return fail(
        c,
        409,
        "IDEMPOTENCY_CONFLICT",
        "This invitation was already issued; create a new one for a new link",
      );
  }
  if (
    !(await takeRateLimit(
      c.env.DB,
      `match:${await sha256(session!.userId)}`,
      5,
      3_600_000,
    ))
  ) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  const made = await createMatch(c.env.DB, session!.userId, key);
  if (made.status === "conflict")
    return fail(
      c,
      409,
      "IDEMPOTENCY_CONFLICT",
      "This invitation was already issued; create a new one for a new link",
    );
  return c.json(
    {
      success: true,
      data: {
        id: made.id,
        url: `${new URL(c.req.url).origin}/match/${made.token}`,
        expiresAt: made.expiresAt,
      },
    },
    201,
  );
});
matches.get("/matches/:token", async (c) => {
  const match = await lookup(c);
  if (!match) return fail(c, 404, "NOT_FOUND", "Resource not found");
  const questions = await questionsForVersion(c.env.DB, match.questionVersion);
  if (questions.length !== 12)
    return fail(c, 503, "UNAVAILABLE", "Questions are unavailable");
  const people = await participants(c.env.DB, match.id);
  const session = await current(c);
  const self = people.find((person) => person.userId === session?.userId);
  return c.json({
    success: true,
    data: {
      version: match.questionVersion,
      expiresAt: match.expiresAt,
      participantCount: people.length,
      joined: Boolean(self),
      completed: Boolean(self?.completedAt),
      consent: Boolean(self?.shareConsent),
      questions: questions.map(questionDto),
    },
  });
});
matches.post("/matches/:token/join", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  if (session!.role === "guest")
    return fail(c, 403, "UPGRADE_REQUIRED", "Connect Google to join a match");
  const match = await lookup(c);
  if (!match) return fail(c, 404, "NOT_FOUND", "Resource not found");
  const joined = await joinMatch(c.env.DB, match.id, session!.userId);
  if (joined === "full")
    return fail(
      c,
      409,
      "MATCH_FULL",
      "This match already has two participants",
    );
  return c.json({ success: true, data: { joined: true } });
});
matches.post("/matches/:token/answers", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  const match = await lookup(c);
  if (!match) return fail(c, 404, "NOT_FOUND", "Resource not found");
  const self = (await participants(c.env.DB, match.id)).find(
    (person) => person.userId === session!.userId,
  );
  if (!self) return fail(c, 404, "NOT_FOUND", "Resource not found");
  if (self.completedAt)
    return fail(c, 409, "ALREADY_SUBMITTED", "Answers cannot be changed");
  let parsed;
  try {
    parsed = submission.safeParse(await boundedJson(c));
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!parsed.success || parsed.data.version !== match.questionVersion)
    return fail(c, 400, "INVALID_INPUT", "Invalid answers");
  const questions = await questionsForVersion(c.env.DB, match.questionVersion);
  const valid = new Map(
    questions.map((q) => [
      q.id,
      new Set(
        (JSON.parse(q.optionsJson) as { id: string }[]).map(
          (option) => option.id,
        ),
      ),
    ]),
  );
  if (
    valid.size !== 12 ||
    new Set(parsed.data.answers.map((answer) => answer.questionId)).size !==
      12 ||
    parsed.data.answers.some(
      (answer) => !valid.get(answer.questionId)?.has(answer.answerId),
    )
  )
    return fail(c, 400, "INVALID_INPUT", "Answer each question once");
  const saved = await submitAnswers(
    c.env.DB,
    match,
    self,
    parsed.data.answers,
    parsed.data.consent,
  );
  if (!saved)
    return fail(c, 409, "ALREADY_SUBMITTED", "Answers cannot be changed");
  return c.json({
    success: true,
    data: { completed: true, consent: parsed.data.consent },
  });
});
matches.get("/matches/:token/results", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  const match = await lookup(c);
  if (!match) return fail(c, 404, "NOT_FOUND", "Resource not found");
  const people = await participants(c.env.DB, match.id);
  if (!people.some((person) => person.userId === session.userId))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  if (
    people.length !== 2 ||
    people.some((person) => !person.completedAt || !person.shareConsent)
  )
    return c.json({ success: true, data: { ready: false } });
  const result = await resultForMatch(c.env.DB, match.id, people);
  if (!result) return fail(c, 503, "UNAVAILABLE", "Results are unavailable");
  return c.json({ success: true, data: { ready: true, ...result } });
});
matches.delete("/matches/:token/consent", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  const match = await lookup(c);
  if (!match || !(await revokeConsent(c.env.DB, match.id, session!.userId)))
    return fail(c, 404, "NOT_FOUND", "Resource not found");
  return c.json({ success: true, data: { consent: false } });
});
