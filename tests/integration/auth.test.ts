import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import {
  createGuest,
  deleteAccount,
  exportAccount,
  finishGoogleSignIn,
  hasRole,
  newSession,
  readSelf,
  readSession,
} from "../../src/server/repositories/auth";
import { createManualTrack } from "../../src/server/repositories/catalog";
import { app } from "../../src/server/app";

let db: D1Database;
let dispose: () => Promise<void>;
beforeAll(async () => {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    persist: false,
    remoteBindings: false,
  });
  db = proxy.env.DB;
  dispose = proxy.dispose;
  await db.exec(readFileSync("migrations/0001_catalog.sql", "utf8"));
  await db.exec(readFileSync("migrations/0003_authentication.sql", "utf8"));
  await db.exec(readFileSync("migrations/0004_manual_dedup.sql", "utf8"));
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
});
afterAll(async () => {
  if (dispose) await dispose();
});

describe("authentication on local D1", () => {
  it("rotates a session and rejects its old token", async () => {
    const guest = await createGuest(db);
    const old = await readSession(db, guest.token);
    expect(old?.userId).toBe(guest.userId);
    const rotated = await newSession(db, guest.userId, old!.id);
    expect(await readSession(db, guest.token)).toBeNull();
    expect((await readSession(db, rotated.token))?.userId).toBe(guest.userId);
    expect(hasRole(old!, "admin")).toBe(false);
    expect(hasRole(old!, "guest")).toBe(true);
    expect(hasRole(null, "guest")).toBe(false);
  });
  it("preserves guest preferences and identity across upgrade", async () => {
    const guest = await createGuest(db);
    await db
      .prepare("UPDATE user_preferences SET locale='am' WHERE user_id=?")
      .bind(guest.userId)
      .run();
    const old = await readSession(db, guest.token);
    const result = await finishGoogleSignIn(
      db,
      { sub: "google-history", email: "history@example.test", name: "History" },
      old,
    );
    expect(result.collision).toBe(false);
    if (result.collision) return;
    expect(result.userId).toBe(guest.userId);
    expect(await readSession(db, guest.token)).toBeNull();
    expect((await readSession(db, result.token))?.role).toBe("user");
    expect((await readSelf(db, guest.userId))?.preferences.locale).toBe("am");
  });
  it("keeps a second guest intact on provider and email collisions", async () => {
    const first = await createGuest(db);
    const firstResult = await finishGoogleSignIn(
      db,
      { sub: "collision-sub", email: "collision@example.test", name: null },
      await readSession(db, first.token),
    );
    expect(firstResult.collision).toBe(false);
    const second = await createGuest(db);
    const session = await readSession(db, second.token);
    const providerCollision = await finishGoogleSignIn(
      db,
      { sub: "collision-sub", email: "collision@example.test", name: null },
      session,
    );
    const emailCollision = await finishGoogleSignIn(
      db,
      { sub: "other-sub", email: "collision@example.test", name: null },
      session,
    );
    expect(providerCollision.collision).toBe(true);
    expect(emailCollision.collision).toBe(true);
    expect((await readSession(db, second.token))?.userId).toBe(second.userId);
    expect((await readSelf(db, second.userId))?.role).toBe("guest");
  });
  it("isolates exports and self records by authenticated user ID", async () => {
    const one = await createGuest(db);
    const two = await createGuest(db);
    await db
      .prepare("UPDATE users SET display_name='Secret' WHERE id=?")
      .bind(two.userId)
      .run();
    const exported = await exportAccount(db, one.userId);
    expect(exported.user?.id).toBe(one.userId);
    expect(JSON.stringify(exported)).not.toContain("Secret");
    await deleteAccount(db, one.userId);
    expect(await readSession(db, one.token)).toBeNull();
    expect((await readSelf(db, two.userId))?.displayName).toBe("Secret");
  });
  it("exports every page of owned history", async () => {
    const guest = await createGuest(db);
    const track = await createManualTrack(db, {
      title: `Export ${crypto.randomUUID()}`,
      artists: ["Local Artist"],
    });
    for (let start = 0; start < 501; start += 100) {
      const statements = Array.from(
        { length: Math.min(100, 501 - start) },
        (_, offset) => {
          const now = Date.now() + start + offset;
          return db
            .prepare(
              "INSERT INTO frequencies(id,user_id,track_id,visibility,status,created_at,expires_at,updated_at) VALUES(?,?,?,'private','archived',?,?,?)",
            )
            .bind(
              crypto.randomUUID(),
              guest.userId,
              track.id,
              now,
              now + 86400000,
              now,
            );
        },
      );
      await db.batch(statements);
    }
    const exported = await exportAccount(db, guest.userId);
    expect(exported.frequencies).toHaveLength(501);
    expect(exported.frequencies.every((row) => row.trackId === track.id)).toBe(
      true,
    );
  }, 30000);
  it("lets restricted accounts sign out and delete their data", async () => {
    const signingOut = await createGuest(db);
    const restricted = await createGuest(db);
    await db
      .prepare("UPDATE users SET restricted_until=? WHERE id IN (?,?)")
      .bind(Date.now() + 86400000, restricted.userId, signingOut.userId)
      .run();
    const logout = await app.request(
      "http://localhost/api/v1/auth/logout",
      {
        method: "POST",
        headers: {
          Origin: "http://localhost",
          Cookie: `frequency_session=${signingOut.token}`,
          "X-CSRF-Token": signingOut.csrf,
        },
      },
      { DB: db, ASSETS: {} as Fetcher },
    );
    expect(logout.status).toBe(200);
    expect(await readSession(db, signingOut.token)).toBeNull();
    const headers = {
      Origin: "http://localhost",
      Cookie: `frequency_session=${restricted.token}`,
      "X-CSRF-Token": restricted.csrf,
    };
    const response = await app.request(
      "http://localhost/api/v1/me",
      {
        method: "DELETE",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "DELETE" }),
      },
      { DB: db, ASSETS: {} as Fetcher },
    );
    expect(response.status).toBe(200);
    expect(await readSession(db, restricted.token)).toBeNull();
  });
  it("deduplicates simultaneous manual track writes", async () => {
    const input = {
      title: `Shared ${crypto.randomUUID()}`,
      artists: ["One Artist", "Another Artist"],
    };
    const tracks = await Promise.all(
      Array.from({ length: 3 }, () => createManualTrack(db, input)),
    );
    expect(new Set(tracks.map((track) => track.id)).size).toBe(1);
    const count = await db
      .prepare("SELECT count(*) AS count FROM tracks WHERE id=?")
      .bind(tracks[0].id)
      .first<{ count: number }>();
    expect(count?.count).toBe(1);
  });
});
