import { describe, expect, it } from "vitest";
import {
  googleAuthorizeUrl,
  newChallenge,
  verifyGoogleIdToken,
} from "../../src/server/services/google";

function base64url(value: Uint8Array) {
  return btoa(String.fromCharCode(...value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}
describe("Google OIDC validation", () => {
  it("generates independent state, nonce, and PKCE challenge", async () => {
    const challenge = await newChallenge();
    expect(challenge.state).not.toBe(challenge.nonce);
    expect(challenge.verifier).not.toBe(challenge.challenge);
    const url = new URL(
      googleAuthorizeUrl(
        "client",
        "https://example.test/callback",
        challenge.state,
        challenge.nonce,
        challenge.challenge,
      ),
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe(challenge.state);
  });
  it("checks signature, audience, nonce, expiry, and verified email", async () => {
    const pair = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const fakeFetch = async () =>
      new Response(
        JSON.stringify({
          keys: [{ ...publicKey, kid: "test", alg: "RS256", use: "sig" }],
        }),
      );
    async function signed(claims: Record<string, unknown>) {
      const head = base64url(
        new TextEncoder().encode(JSON.stringify({ alg: "RS256", kid: "test" })),
      );
      const body = base64url(new TextEncoder().encode(JSON.stringify(claims)));
      const signature = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        pair.privateKey,
        new TextEncoder().encode(`${head}.${body}`),
      );
      return `${head}.${body}.${base64url(new Uint8Array(signature))}`;
    }
    const claims = {
      iss: "https://accounts.google.com",
      aud: "client",
      sub: "stable-sub",
      exp: Math.floor(Date.now() / 1000) + 300,
      iat: Math.floor(Date.now() / 1000),
      nonce: "nonce",
      email: "Person@Example.test",
      email_verified: true,
    };
    const token = await signed(claims);
    expect(
      (await verifyGoogleIdToken(token, "client", "nonce", fakeFetch)).email,
    ).toBe("person@example.test");
    await expect(
      verifyGoogleIdToken(token, "other", "nonce", fakeFetch),
    ).rejects.toThrow();
    await expect(
      verifyGoogleIdToken(token, "client", "wrong", fakeFetch),
    ).rejects.toThrow();
    await expect(
      verifyGoogleIdToken(
        await signed({ ...claims, email_verified: false }),
        "client",
        "nonce",
        fakeFetch,
      ),
    ).rejects.toThrow();
    await expect(
      verifyGoogleIdToken(
        await signed({ ...claims, exp: 1 }),
        "client",
        "nonce",
        fakeFetch,
      ),
    ).rejects.toThrow();
  });
});
