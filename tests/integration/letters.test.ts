import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { app } from "../../src/server/app";
import type { Bindings } from "../../src/server/app";
import {
  createGuest,
  finishGoogleSignIn,
  readSession,
  exportAccount,
  deleteAccount,
} from "../../src/server/repositories/auth";
import { createManualTrack } from "../../src/server/repositories/catalog";
import { sha256 } from "../../src/server/services/security";

let db: D1Database;
let dispose: () => Promise<void>;
let trackId: string;
const origin = "http://localhost";
beforeAll(async () => {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    persist: false,
    remoteBindings: false,
  });
  db = proxy.env.DB;
  dispose = proxy.dispose;
  for (const file of [
    "0001_catalog.sql",
    "0002_catalog_seed.sql",
    "0003_authentication.sql",
    "0004_manual_dedup.sql",
  ])
    await db.exec(readFileSync(`migrations/${file}`, "utf8"));
  for (const file of [
    "0005_daily_frequency.sql",
    "0006_wavelength.sql",
    "0007_diary_collections.sql",
    "0008_unspoken.sql",
    "0009_pulse_admin.sql",
    "0010_match.sql",
  ])
    for (const statement of readFileSync(`migrations/${file}`, "utf8")
      .split(";")
      .map((x) => x.trim())
      .filter(Boolean))
      await db.prepare(statement).run();
  trackId = (
    await createManualTrack(db, {
      title: `Letter ${crypto.randomUUID()}`,
      artists: ["Artist"],
    })
  ).id;
});
afterAll(async () => {
  if (dispose) await dispose();
});
function request(
  path: string,
  session?: { token: string; csrf: string },
  method = "GET",
  body?: object,
) {
  return app.request(
    `${origin}/api/v1${path}`,
    {
      method,
      headers: {
        ...(session
          ? {
              Cookie: `frequency_session=${session.token}`,
              "X-CSRF-Token": session.csrf,
            }
          : {}),
        Origin: origin,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
    {
      DB: db,
      ASSETS: { fetch: () => Promise.resolve(new Response()) } as Fetcher,
    } as Bindings,
  );
}
async function registered() {
  const guest = await createGuest(db);
  const result = await finishGoogleSignIn(
    db,
    {
      sub: crypto.randomUUID(),
      email: `${crypto.randomUUID()}@test.example`,
      name: "Sender",
    },
    await readSession(db, guest.token),
  );
  if (result.collision) throw Error("collision");
  const csrf = "test-csrf";
  await db
    .prepare("UPDATE sessions SET csrf_hash=? WHERE token_hash=?")
    .bind(await sha256(csrf), await sha256(result.token))
    .run();
  return { token: result.token, csrf, userId: result.userId };
}
describe("song letters on local D1", () => {
  it("rejects guests, opens bearer link without login, hides identity and token from metadata/export", async () => {
    const guest = await createGuest(db);
    expect(
      (await request("/letters", guest, "POST", { trackId, signed: false }))
        .status,
    ).toBe(403);
    const sender = await registered();
    const made = await request("/letters", sender, "POST", {
      trackId,
      message: "Only the recipient sees this",
      signed: false,
      expiryDays: 7,
    });
    expect(made.status).toBe(201);
    const data = (await made.json()).data as { id: string; url: string };
    const token = data.url.split("/").at(-1)!;
    const row = await db
      .prepare("SELECT token_hash AS hash FROM song_letters WHERE id=?")
      .bind(data.id)
      .first<{ hash: string }>();
    expect(row?.hash).toBe(await sha256(token));
    expect(JSON.stringify(row)).not.toContain(token);
    const opened = await request(`/letters/${token}`);
    expect(opened.status).toBe(200);
    const safe = JSON.stringify((await opened.json()).data);
    expect(safe).toContain("Only the recipient");
    expect(safe).not.toContain(sender.userId);
    expect(safe).not.toContain("Sender");
    expect(safe).not.toContain(token);
    const list = await request("/me/letters", sender);
    expect(JSON.stringify(await list.json())).not.toContain(token);
    const exported = JSON.stringify(await exportAccount(db, sender.userId));
    expect(exported).toContain("Only the recipient");
    expect(exported).not.toContain(token);
    await deleteAccount(db, sender.userId);
    expect((await request(`/letters/${token}`)).status).toBe(404);
  });
  it("revokes immediately, checks expiry boundary, and accepts an unauthenticated report", async () => {
    const sender = await registered();
    const made = await request("/letters", sender, "POST", {
      trackId,
      signed: true,
      expiryDays: 1,
    });
    const { id, url } = (await made.json()).data as { id: string; url: string };
    const token = url.split("/").at(-1)!;
    expect((await request(`/letters/${token}`)).status).toBe(200);
    expect(
      (
        await request(`/letters/${token}/report`, undefined, "POST", {
          reason: "spam",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await db
          .prepare(
            "SELECT COUNT(*) AS count FROM letter_reports WHERE letter_id=?",
          )
          .bind(id)
          .first<{ count: number }>()
      )?.count,
    ).toBe(1);
    expect((await request(`/letters/${id}`, sender, "DELETE")).status).toBe(
      200,
    );
    expect((await request(`/letters/${token}`)).status).toBe(404);
    const second = await request("/letters", sender, "POST", {
      trackId,
      expiryDays: 1,
    });
    const secondUrl = ((await second.json()).data as { url: string }).url;
    const secondToken = secondUrl.split("/").at(-1)!;
    await db
      .prepare("UPDATE song_letters SET expires_at=? WHERE token_hash=?")
      .bind(Date.now(), await sha256(secondToken))
      .run();
    expect((await request(`/letters/${secondToken}`)).status).toBe(404);
  });
});
