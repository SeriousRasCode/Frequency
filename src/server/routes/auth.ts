import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import type { Bindings } from "../app";
import {
  createGuest,
  deleteAccount,
  exportAccount,
  finishGoogleSignIn,
  readSelf,
  readSession,
  takeRateLimit,
} from "../repositories/auth";
import type { Session } from "../repositories/auth";
import { validTimezone } from "../services/calendar";
import {
  boundedJson,
  clearSessionCookie,
  fail,
  sameOrigin,
  sessionCookie,
  sessionToken,
  sha256,
} from "../services/security";
import {
  exchangeGoogleCode,
  googleAuthorizeUrl,
  newChallenge,
  verifyGoogleIdToken,
} from "../services/google";

export const auth = new Hono<{ Bindings: Bindings }>();
const selfPatch = z
  .object({
    displayName: z.string().trim().min(1).max(80).nullable().optional(),
    username: z
      .string()
      .regex(/^[a-z0-9_]{3,30}$/)
      .nullable()
      .optional(),
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .optional(),
  })
  .strict();
const preferencesPatch = z
  .object({
    locale: z.enum(["en", "am"]).optional(),
    theme: z.enum(["dark", "light", "system"]).optional(),
    timezone: z.string().min(1).max(100).refine(validTimezone).optional(),
    countryOptIn: z.boolean().optional(),
  })
  .strict();

async function current(c: Parameters<typeof sessionToken>[0]) {
  return readSession(c.env.DB, sessionToken(c));
}
async function mutation(
  c: Parameters<typeof sessionToken>[0],
  session: Session | null,
  allowRestricted = false,
) {
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  const restriction = allowRestricted
    ? null
    : await c.env.DB.prepare(
        "SELECT restricted_until AS until FROM users WHERE id=?",
      )
        .bind(session.userId)
        .first<{ until: number | null }>();
  if (restriction?.until && restriction.until > Date.now())
    return fail(
      c,
      403,
      "ACCOUNT_RESTRICTED",
      "This account is temporarily restricted",
    );
  if (!sameOrigin(c.req.raw))
    return fail(c, 403, "BAD_ORIGIN", "Request origin is not allowed");
  const csrf = c.req.header("X-CSRF-Token");
  if (!csrf || (await sha256(csrf)) !== session.csrfHash)
    return fail(c, 403, "BAD_CSRF", "Invalid CSRF token");
  return null;
}
export { mutation, current };

auth.get("/auth/config", (c) =>
  c.json({
    success: true,
    data: {
      googleAvailable: Boolean(
        c.env.GOOGLE_CLIENT_ID &&
        c.env.GOOGLE_CLIENT_SECRET &&
        (c.env.RATE_LIMIT_SECRET ||
          ["127.0.0.1", "localhost"].includes(new URL(c.req.url).hostname)),
      ),
    },
  }),
);

auth.post("/auth/guest", async (c) => {
  if (!sameOrigin(c.req.raw))
    return fail(c, 403, "BAD_ORIGIN", "Request origin is not allowed");
  if (await current(c))
    return fail(
      c,
      409,
      "SESSION_EXISTS",
      "Sign out before creating another guest session",
    );
  const isLocal = ["127.0.0.1", "localhost"].includes(
    new URL(c.req.url).hostname,
  );
  const ip = c.req.header("CF-Connecting-IP") ?? (isLocal ? "local" : null);
  if (!ip || (!c.env.RATE_LIMIT_SECRET && !isLocal))
    return fail(
      c,
      503,
      "RATE_LIMIT_UNAVAILABLE",
      "Guest sign in is temporarily unavailable",
    );
  await c.env.DB.prepare(
    "DELETE FROM rate_limits WHERE bucket IN (SELECT bucket FROM rate_limits WHERE window_start<? LIMIT 100)",
  )
    .bind(Date.now() - 48 * 60 * 60 * 1000)
    .run();
  const bucket = await sha256(
    `${c.env.RATE_LIMIT_SECRET ?? "local"}:${new Date().toISOString().slice(0, 10)}:${ip}`,
  );
  if (
    !(await takeRateLimit(
      c.env.DB,
      `guest:${bucket}`,
      isLocal ? 1000 : 10,
      60 * 60 * 1000,
    ))
  ) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  const guest = await createGuest(c.env.DB);
  sessionCookie(c, guest.token);
  return c.json(
    {
      success: true,
      data: {
        user: await readSelf(c.env.DB, guest.userId),
        csrfToken: guest.csrf,
      },
    },
    201,
  );
});

auth.get("/me", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  const self = await readSelf(c.env.DB, session.userId);
  return self
    ? c.json({ success: true, data: { user: self } })
    : fail(c, 401, "UNAUTHENTICATED", "A session is required");
});

auth.get("/auth/csrf", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  // A CSRF value is only delivered to a same-origin page. A separate token is
  // rotated here and persisted, so a restored session can make mutations.
  const csrf = (await newChallenge()).state;
  await c.env.DB.prepare(
    "UPDATE sessions SET csrf_hash=? WHERE id=? AND revoked_at IS NULL",
  )
    .bind(await sha256(csrf), session.id)
    .run();
  return c.json({ success: true, data: { csrfToken: csrf } });
});

auth.post("/auth/logout", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session, true);
  if (error) return error;
  await c.env.DB.prepare(
    "UPDATE sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL",
  )
    .bind(Date.now(), session!.id)
    .run();
  clearSessionCookie(c);
  return c.json({ success: true, data: { loggedOut: true } });
});

auth.patch("/me", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  let parsed;
  try {
    parsed = selfPatch.safeParse(await boundedJson(c));
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!parsed.success || Object.keys(parsed.data).length === 0)
    return fail(c, 400, "INVALID_INPUT", "Invalid profile values");
  const value = parsed.data;
  try {
    await c.env.DB.prepare(
      "UPDATE users SET display_name=CASE WHEN ? THEN ? ELSE display_name END,username=CASE WHEN ? THEN ? ELSE username END,country_code=CASE WHEN ? THEN ? ELSE country_code END WHERE id=? AND deleted_at IS NULL",
    )
      .bind(
        "displayName" in value ? 1 : 0,
        value.displayName ?? null,
        "username" in value ? 1 : 0,
        value.username ?? null,
        "countryCode" in value ? 1 : 0,
        value.countryCode ?? null,
        session!.userId,
      )
      .run();
  } catch {
    return fail(c, 409, "USERNAME_TAKEN", "Username is unavailable");
  }
  return c.json({
    success: true,
    data: { user: await readSelf(c.env.DB, session!.userId) },
  });
});

auth.patch("/me/preferences", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  let parsed;
  try {
    parsed = preferencesPatch.safeParse(await boundedJson(c));
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!parsed.success || Object.keys(parsed.data).length === 0)
    return fail(c, 400, "INVALID_INPUT", "Invalid preference values");
  const p = parsed.data;
  if (p.timezone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: p.timezone });
    } catch {
      return fail(c, 400, "INVALID_INPUT", "Invalid timezone");
    }
  }
  await c.env.DB.prepare(
    "UPDATE user_preferences SET locale=COALESCE(?,locale),theme=COALESCE(?,theme),timezone=COALESCE(?,timezone),country_opt_in=COALESCE(?,country_opt_in) WHERE user_id=?",
  )
    .bind(
      p.locale ?? null,
      p.theme ?? null,
      p.timezone ?? null,
      p.countryOptIn === undefined ? null : Number(p.countryOptIn),
      session!.userId,
    )
    .run();
  return c.json({
    success: true,
    data: { user: await readSelf(c.env.DB, session!.userId) },
  });
});

auth.get("/me/export", async (c) => {
  const session = await current(c);
  if (!session) return fail(c, 401, "UNAUTHENTICATED", "A session is required");
  c.header("Content-Disposition", "attachment; filename=frequency-export.json");
  return c.json({
    success: true,
    data: await exportAccount(c.env.DB, session.userId),
  });
});

auth.delete("/me", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session, true);
  if (error) return error;
  let body: unknown;
  try {
    body = await boundedJson(c);
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!z.object({ confirmation: z.literal("DELETE") }).safeParse(body).success)
    return fail(c, 400, "CONFIRMATION_REQUIRED", "Confirm account deletion");
  await deleteAccount(c.env.DB, session!.userId);
  clearSessionCookie(c);
  return c.json({ success: true, data: { deleted: true } });
});

auth.get("/auth/google", async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET)
    return fail(
      c,
      503,
      "GOOGLE_UNAVAILABLE",
      "Google sign in is not configured",
    );
  const isLocal = ["127.0.0.1", "localhost"].includes(
    new URL(c.req.url).hostname,
  );
  const ip = c.req.header("CF-Connecting-IP") ?? (isLocal ? "local" : null);
  if (!ip || (!isLocal && !c.env.RATE_LIMIT_SECRET))
    return fail(
      c,
      503,
      "RATE_LIMIT_UNAVAILABLE",
      "Sign in is temporarily unavailable",
    );
  const bucket = await sha256(
    `${c.env.RATE_LIMIT_SECRET ?? "local"}:${new Date().toISOString().slice(0, 10)}:${ip}`,
  );
  if (
    !(await takeRateLimit(
      c.env.DB,
      `oauth:${bucket}`,
      isLocal ? 1000 : 20,
      60 * 60 * 1000,
    ))
  ) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  const session = await current(c);
  await c.env.DB.prepare(
    "DELETE FROM oauth_challenges WHERE state_hash IN (SELECT state_hash FROM oauth_challenges WHERE expires_at<? LIMIT 100)",
  )
    .bind(Date.now())
    .run();
  const challenge = await newChallenge();
  await c.env.DB.prepare(
    "INSERT INTO oauth_challenges(state_hash,session_id,code_verifier,nonce,expires_at) VALUES(?,?,?,?,?)",
  )
    .bind(
      challenge.stateHash,
      session?.id ?? null,
      challenge.verifier,
      challenge.nonce,
      Date.now() + 10 * 60 * 1000,
    )
    .run();
  setCookie(c, "frequency_oauth_state", challenge.state, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/api/v1/auth/google",
    maxAge: 600,
  });
  const redirectUri = new URL(
    "/api/v1/auth/google/callback",
    c.req.url,
  ).toString();
  return c.redirect(
    googleAuthorizeUrl(
      c.env.GOOGLE_CLIENT_ID,
      redirectUri,
      challenge.state,
      challenge.nonce,
      challenge.challenge,
    ),
  );
});

auth.get("/auth/google/callback", async (c) => {
  const state = c.req.query("state");
  const code = c.req.query("code");
  const cookieState = getCookie(c, "frequency_oauth_state");
  deleteCookie(c, "frequency_oauth_state", { path: "/api/v1/auth/google" });
  if (
    !state ||
    !code ||
    state !== cookieState ||
    !c.env.GOOGLE_CLIENT_ID ||
    !c.env.GOOGLE_CLIENT_SECRET
  )
    return fail(c, 400, "OAUTH_INVALID", "Sign in could not be verified");
  const row = await c.env.DB.prepare(
    "DELETE FROM oauth_challenges WHERE state_hash=? AND expires_at>? RETURNING session_id AS sessionId,code_verifier AS verifier,nonce",
  )
    .bind(await sha256(state), Date.now())
    .first<{ sessionId: string | null; verifier: string; nonce: string }>();
  if (!row)
    return fail(c, 400, "OAUTH_INVALID", "Sign in could not be verified");
  const session = await current(c);
  if (row.sessionId !== (session?.id ?? null))
    return fail(c, 400, "OAUTH_INVALID", "Sign in could not be verified");
  let identity;
  try {
    const uri = new URL("/api/v1/auth/google/callback", c.req.url).toString();
    const idToken = await exchangeGoogleCode(
      code,
      row.verifier,
      c.env.GOOGLE_CLIENT_ID,
      c.env.GOOGLE_CLIENT_SECRET,
      uri,
    );
    identity = await verifyGoogleIdToken(
      idToken,
      c.env.GOOGLE_CLIENT_ID,
      row.nonce,
    );
  } catch {
    return fail(
      c,
      503,
      "GOOGLE_UNAVAILABLE",
      "Google sign in could not be completed",
    );
  }
  const result = await finishGoogleSignIn(c.env.DB, identity, session);
  if (result.collision)
    return fail(
      c,
      409,
      "ACCOUNT_COLLISION",
      "This account could not be linked. Your guest history is preserved.",
    );
  sessionCookie(c, result.token);
  return c.redirect("/profile?auth=connected");
});
