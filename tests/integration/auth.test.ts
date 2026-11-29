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
