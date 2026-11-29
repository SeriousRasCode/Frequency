import { z } from "zod";
import { randomToken, sha256 } from "./security";

const headerSchema = z.object({
  alg: z.literal("RS256"),
  kid: z.string().min(1),
});
const claimsSchema = z.object({
  iss: z.enum(["https://accounts.google.com", "accounts.google.com"]),
  aud: z.string(),
  sub: z.string().min(1),
  exp: z.number().int(),
  iat: z.number().int(),
  nonce: z.string(),
  email: z.email(),
  email_verified: z.literal(true),
  name: z.string().optional(),
});

function decodePart(part: string): Uint8Array {
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(
    atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
    (c) => c.charCodeAt(0),
  );
}

export function googleAuthorizeUrl(
  clientId: string,
  redirectUri: string,
  state: string,
  nonce: string,
  challenge: string,
) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

export async function newChallenge() {
  const state = randomToken();
  const nonce = randomToken();
  const verifier = randomToken();
  const challenge = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(verifier),
        ),
      ),
    ),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
  return { state, nonce, verifier, challenge, stateHash: await sha256(state) };
}

export async function verifyGoogleIdToken(
  token: string,
  clientId: string,
  nonce: string,
  fetcher: typeof fetch = fetch,
) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("INVALID_ID_TOKEN");
  const [encodedHeader, encodedClaims, encodedSignature] = parts as [
    string,
    string,
    string,
  ];
  const header = headerSchema.parse(
    JSON.parse(new TextDecoder().decode(decodePart(encodedHeader))),
  );
  const claims = claimsSchema.parse(
    JSON.parse(new TextDecoder().decode(decodePart(encodedClaims))),
  );
  const now = Math.floor(Date.now() / 1000);
  if (
    claims.aud !== clientId ||
    claims.nonce !== nonce ||
    claims.exp <= now ||
    claims.iat > now + 60
  )
    throw new Error("INVALID_ID_TOKEN");
  const response = await fetcher("https://www.googleapis.com/oauth2/v3/certs", {
    cf: { cacheTtl: 300, cacheEverything: true },
    signal: AbortSignal.timeout(5000),
  } as RequestInit);
  if (!response.ok) throw new Error("GOOGLE_KEYS_UNAVAILABLE");
  const keys = z
    .object({
      keys: z.array(
        z
          .object({
            kid: z.string(),
            kty: z.literal("RSA"),
            alg: z.literal("RS256"),
            use: z.literal("sig"),
          })
          .passthrough(),
      ),
    })
    .parse(await response.json()).keys;
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) throw new Error("INVALID_ID_TOKEN");
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk as JsonWebKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signed = new TextEncoder().encode(`${encodedHeader}.${encodedClaims}`);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    decodePart(encodedSignature),
    signed,
  );
  if (!valid) throw new Error("INVALID_ID_TOKEN");
  return {
    sub: claims.sub,
    email: claims.email.toLowerCase(),
    name: claims.name ?? null,
  };
}

export async function exchangeGoogleCode(
  code: string,
  verifier: string,
  clientId: string,
  clientSecret: string,
  redirectUri: string,
  fetcher: typeof fetch = fetch,
) {
  const response = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      code_verifier: verifier,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("GOOGLE_TOKEN_UNAVAILABLE");
  return z.object({ id_token: z.string() }).parse(await response.json())
    .id_token;
}
