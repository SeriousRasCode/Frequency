import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Context } from "hono";
import type { Bindings } from "../app";

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function sessionCookie(
  c: Context<{ Bindings: Bindings }>,
  token: string,
) {
  setCookie(c, "frequency_session", token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MS / 1000,
  });
}

export function clearSessionCookie(c: Context<{ Bindings: Bindings }>) {
  deleteCookie(c, "frequency_session", { path: "/" });
}

export function sessionToken(c: Context<{ Bindings: Bindings }>) {
  return getCookie(c, "frequency_session");
}

export function fail(
  c: Context<{ Bindings: Bindings }>,
  status: 400 | 401 | 403 | 404 | 409 | 429 | 503,
  code: string,
  message: string,
) {
  return c.json(
    {
      success: false,
      error: {
        code,
        message,
        requestId: c.res.headers.get("X-Request-ID"),
      },
    },
    status,
  );
}

export async function boundedJson(c: Context<{ Bindings: Bindings }>) {
  const reader = c.req.raw.body?.getReader();
  if (!reader) throw new Error("EMPTY_BODY");
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 8192) {
      await reader.cancel();
      throw new Error("BODY_TOO_LARGE");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes),
  ) as unknown;
}
