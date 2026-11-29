import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { app } from "../../src/server/app";
import type { Bindings } from "../../src/server/app";
import {
  createGuest,
  deleteAccount,
  exportAccount,
  finishGoogleSignIn,
  readSession,
} from "../../src/server/repositories/auth";
import { createManualTrack } from "../../src/server/repositories/catalog";
import {
  activeFor,
  byId,
  publish,
  updateFrequency,
  removeFrequency,
} from "../../src/server/repositories/frequencies";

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
  ]) {
    await db.exec(readFileSync(`migrations/${file}`, "utf8"));
  }
  for (const statement of readFileSync(
    "migrations/0005_daily_frequency.sql",
    "utf8",
  )
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)) {
    await db.prepare(statement).run();
  }
  for (const statement of readFileSync("migrations/0006_wavelength.sql", "utf8")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean))
    await db.prepare(statement).run();
  for (const statement of readFileSync(
    "migrations/0007_diary_collections.sql",
    "utf8",
  )
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean))
    await db.prepare(statement).run();
  for (const statement of readFileSync("migrations/0008_unspoken.sql", "utf8")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean))
    await db.prepare(statement).run();
  for (const statement of readFileSync(
    "migrations/0009_pulse_admin.sql",
    "utf8",
  )
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean))
    await db.prepare(statement).run();
  for (const statement of readFileSync("migrations/0010_match.sql", "utf8")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean))
    await db.prepare(statement).run();
  trackId = (
    await createManualTrack(db, {
      title: `Test ${crypto.randomUUID()}`,
      artists: ["Test Artist"],
    })
  ).id;
});
afterAll(async () => {
  if (dispose) await dispose();
});
const input = {
  trackId,
  moodIds: ["peaceful", "reflective"],
  thought: "A moment",
  visibility: "anonymous" as const,
};
function env() {
  return {
    DB: db,
    ASSETS: { fetch: () => Promise.resolve(new Response()) } as Fetcher,
  } as Bindings;
}
function request(path: string, init?: RequestInit) {
  return app.request(`${origin}/api/v1${path}`, init, env());
}

describe("daily frequency on local D1", () => {
  it("serializes simultaneous replacements and archives all prior posts without orphan moods", async () => {
    const guest = await createGuest(db);
    const value = { ...input, trackId };
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        publish(db, guest.userId, value, null, null),
      ),
    );
    expect(new Set(results.map((r) => r.row.id)).size).toBe(4);
    const rows = (
      await db
        .prepare("SELECT id,status FROM frequencies WHERE user_id=?")
        .bind(guest.userId)
        .all<{ id: string; status: string }>()
    ).results;
    expect(rows.filter((r) => r.status === "published")).toHaveLength(1);
    expect((await activeFor(db, guest.userId))?.id).toBe(
      rows.find((r) => r.status === "published")?.id,
    );
    const moodCount = await db
      .prepare(
        "SELECT count(*) AS n FROM frequency_moods fm JOIN frequencies f ON f.id=fm.frequency_id WHERE f.user_id=?",
      )
      .bind(guest.userId)
      .first<{ n: number }>();
    expect(moodCount?.n).toBe(8);
  });
  it("omits identity and private fields for anonymous readers and enforces expiry at its exact boundary", async () => {
    const guest = await createGuest(db);
    const row = (
      await publish(db, guest.userId, { ...input, trackId }, null, null)
    ).row;
    const edited = await updateFrequency(
      db,
      row.id,
      guest.userId,
      row.version,
      { privateNote: "Only mine" },
    );
    expect(typeof edited).toBe("object");
    const publicResponse = await request(`/frequencies/${row.id}`);
    expect(publicResponse.status).toBe(200);
    const publicBody = (await publicResponse.json()) as {
      data: Record<string, unknown>;
    };
    expect(publicBody.data.author).toBeNull();
    expect(publicBody.data).not.toHaveProperty("privateNote");
    expect(publicBody.data).not.toHaveProperty("version");
    expect(JSON.stringify(publicBody)).not.toContain(guest.userId);
    expect(JSON.stringify(publicBody)).not.toContain("Only mine");
    await db
      .prepare("UPDATE frequencies SET created_at=?,expires_at=? WHERE id=?")
      .bind(Date.now() - 86_400_000, Date.now(), row.id)
      .run();
    expect((await request(`/frequencies/${row.id}`)).status).toBe(404);
    const owner = await request(`/frequencies/${row.id}`, {
      headers: { Cookie: `frequency_session=${guest.token}` },
    });
    expect(owner.status).toBe(200);
    expect(JSON.stringify(await owner.json())).toContain("Only mine");
  });
  it("rejects invalid moods without writing and enforces owner edits, versions and deletion", async () => {
    const guest = await createGuest(db);
    const other = await createGuest(db);
    const headers = {
      Origin: origin,
      Cookie: `frequency_session=${guest.token}`,
      "X-CSRF-Token": guest.csrf,
      "Content-Type": "application/json",
    };
    const bad = await request("/frequencies", {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...input,
        trackId,
        moodIds: ["peaceful", "peaceful"],
      }),
    });
    expect(bad.status).toBe(400);
    expect(await activeFor(db, guest.userId)).toBeNull();
    const created = await request("/frequencies", {
      method: "POST",
      headers,
      body: JSON.stringify({ ...input, trackId }),
    });
    expect(created.status).toBe(201);
    const body = (await created.json()) as {
      data: { id: string; version: number };
    };
    const denied = await request(`/frequencies/${body.data.id}`, {
      method: "PATCH",
      headers: {
        ...headers,
        Cookie: `frequency_session=${other.token}`,
        "X-CSRF-Token": other.csrf,
      },
      body: JSON.stringify({ version: 1, thought: "Steal" }),
    });
    expect(denied.status).toBe(404);
    const expiryBefore = (await byId(db, body.data.id))?.expiresAt;
    const changed = await request(`/frequencies/${body.data.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        version: body.data.version,
        thought: "Changed",
        visibility: "private",
      }),
    });
    expect(changed.status).toBe(200);
    const changedBody = (await changed.clone().json()) as {
      data: { expiresAt: number; version: number };
    };
    expect(changedBody.data.expiresAt).toBe(expiryBefore);
    const stale = await request(`/frequencies/${body.data.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ version: body.data.version, thought: "Again" }),
    });
    expect(stale.status).toBe(409);
    expect((await request(`/frequencies/${body.data.id}`)).status).toBe(404);
    expect(await removeFrequency(db, body.data.id, guest.userId)).toBe(true);
    expect(await activeFor(db, guest.userId)).toBeNull();
    expect(await byId(db, body.data.id)).toBeNull();
  });
  it("replays an idempotency key without replacing again and rejects another payload", async () => {
    const guest = await createGuest(db);
    const headers = {
      Origin: origin,
      Cookie: `frequency_session=${guest.token}`,
      "X-CSRF-Token": guest.csrf,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    };
    const body = JSON.stringify({ ...input, trackId });
    const first = await request("/frequencies", {
      method: "POST",
      headers,
      body,
    });
    const repeat = await request("/frequencies", {
      method: "POST",
      headers,
      body,
    });
    expect(first.status).toBe(201);
    expect(repeat.status).toBe(200);
    expect(((await first.json()) as { data: { id: string } }).data.id).toBe(
      ((await repeat.json()) as { data: { id: string } }).data.id,
    );
    expect(
      (
        await request("/frequencies", {
          method: "POST",
          headers,
          body: JSON.stringify({ ...input, trackId, thought: "Different" }),
        })
      ).status,
    ).toBe(409);
    const count = await db
      .prepare("SELECT count(*) AS n FROM frequencies WHERE user_id=?")
      .bind(guest.userId)
      .first<{ n: number }>();
    expect(count?.n).toBe(1);
  });
  it("preserves guest history through upgrade and removes it on account deletion", async () => {
    const guest = await createGuest(db);
    const row = (
      await publish(db, guest.userId, { ...input, trackId }, null, null)
    ).row;
    const upgraded = await finishGoogleSignIn(
      db,
      {
        sub: crypto.randomUUID(),
        email: `${crypto.randomUUID()}@example.test`,
        name: "Listener",
      },
      await readSession(db, guest.token),
    );
    expect(upgraded.collision).toBe(false);
    expect((await activeFor(db, guest.userId))?.id).toBe(row.id);
    expect(JSON.stringify(await exportAccount(db, guest.userId))).toContain(
      row.id,
    );
    await deleteAccount(db, guest.userId);
    expect(await byId(db, row.id)).toBeNull();
    expect(await activeFor(db, guest.userId)).toBeNull();
  });
});
