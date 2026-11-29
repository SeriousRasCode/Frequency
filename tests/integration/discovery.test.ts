import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { app } from "../../src/server/app";
import {
  createGuest,
  deleteAccount,
  exportAccount,
} from "../../src/server/repositories/auth";
import { createManualTrack } from "../../src/server/repositories/catalog";
import { publish } from "../../src/server/repositories/frequencies";
import { jaccard, rank } from "../../src/server/repositories/discovery";
import type { Bindings } from "../../src/server/app";

let db: D1Database;
let dispose: () => Promise<void>;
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
      .map((v) => v.trim())
      .filter(Boolean))
      await db.prepare(statement).run();
});
afterAll(async () => {
  if (dispose) await dispose();
});
function request(path: string, init?: RequestInit) {
  return app.request(`${origin}/api/v1${path}`, init, {
    DB: db,
    ASSETS: { fetch: () => Promise.resolve(new Response()) } as Fetcher,
  } as Bindings);
}
function headers(guest: { token: string; csrf: string }) {
  return {
    Origin: origin,
    Cookie: `frequency_session=${guest.token}`,
    "X-CSRF-Token": guest.csrf,
    "Content-Type": "application/json",
  };
}
async function fixture(
  title: string,
  moodId = "peaceful",
  visibility: "anonymous" | "private" = "anonymous",
) {
  const owner = await createGuest(db);
  const track = await createManualTrack(db, {
    title: `${title} ${crypto.randomUUID()}`,
    artists: ["Discovery Artist"],
  });
  const row = (
    await publish(
      db,
      owner.userId,
      {
        trackId: track.id,
        moodIds: [moodId],
        visibility,
        thought: "A real moment",
      },
      null,
      null,
    )
  ).row;
  return { owner, track, row };
}
describe("wavelength on local D1", () => {
  it("scores shared attributes and missing sets", () => {
    expect(jaccard(new Set(["a", "b"]), new Set(["b", "c"]))).toBe(1 / 3);
    expect(jaccard(new Set(), new Set())).toBe(0);
    expect(
      rank({ sameTrack: true, artist: true, moods: 1, genres: 1, ageHours: 0 }),
    ).toBe(100);
    expect(
      rank({
        sameTrack: false,
        artist: false,
        moods: 0,
        genres: 0,
        ageHours: 24,
      }),
    ).toBe(0);
  });
  it("filters private, expired and both directions of blocks, without leaking anonymous identity", async () => {
    const visible = await fixture("Visible");
    const hidden = await fixture("Hidden", "peaceful", "private");
    const expired = await fixture("Expired");
    await db
      .prepare("UPDATE frequencies SET created_at=?,expires_at=? WHERE id=?")
      .bind(Date.now() - 86_400_000, Date.now(), expired.row.id)
      .run();
    const viewer = await createGuest(db);
    const read = async () =>
      (
        (await (
          await request("/discover", {
            headers: { Cookie: `frequency_session=${viewer.token}` },
          })
        ).json()) as {
          data: {
            items: { id: string; author: unknown; privateNote?: string }[];
          };
        }
      ).data.items;
    const items = await read();
    expect(items.some((i) => i.id === visible.row.id)).toBe(true);
    expect(
      items.some((i) => i.id === hidden.row.id || i.id === expired.row.id),
    ).toBe(false);
    const anonymous = items.find((i) => i.id === visible.row.id)!;
    expect(anonymous.author).toBeNull();
    expect(anonymous).not.toHaveProperty("privateNote");
    expect(JSON.stringify(anonymous)).not.toContain(visible.owner.userId);
    const moodPage = await request("/discover/mood/peaceful");
    expect(moodPage.status).toBe(200);
    expect(JSON.stringify(await moodPage.json())).toContain(visible.row.id);
    expect((await request("/discover?cursor=bad")).status).toBe(400);
    await db
      .prepare(
        "INSERT INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)",
      )
      .bind(viewer.userId, visible.owner.userId, Date.now())
      .run();
    expect((await read()).some((i) => i.id === visible.row.id)).toBe(false);
    expect(
      (
        await request(`/frequencies/${visible.row.id}`, {
          headers: { Cookie: `frequency_session=${viewer.token}` },
        })
      ).status,
    ).toBe(404);
    await db
      .prepare("DELETE FROM blocks WHERE blocker_id=?")
      .bind(viewer.userId)
      .run();
    await db
      .prepare(
        "INSERT INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)",
      )
      .bind(visible.owner.userId, viewer.userId, Date.now())
      .run();
    expect((await read()).some((i) => i.id === visible.row.id)).toBe(false);
  });
  it("uses unique resonance/save rows and idempotent deletes; report and anonymous block work", async () => {
    const { row, track, owner } = await fixture("Action");
    const viewer = await createGuest(db);
    const h = headers(viewer);
    for (let i = 0; i < 2; i++)
      expect(
        (
          await request(`/frequencies/${row.id}/resonate`, {
            method: "PUT",
            headers: h,
          })
        ).status,
      ).toBe(200);
    expect(
      (
        await db
          .prepare("SELECT count(*) AS n FROM resonances WHERE user_id=?")
          .bind(viewer.userId)
          .first<{ n: number }>()
      )?.n,
    ).toBe(1);
    for (let i = 0; i < 2; i++)
      expect(
        (
          await request(`/saved-tracks/${track.id}`, {
            method: "PUT",
            headers: h,
          })
        ).status,
      ).toBe(200);
    expect(
      (
        await db
          .prepare("SELECT count(*) AS n FROM saved_tracks WHERE user_id=?")
          .bind(viewer.userId)
          .first<{ n: number }>()
      )?.n,
    ).toBe(1);
    expect(
      (
        await request("/reports", {
          method: "POST",
          headers: h,
          body: JSON.stringify({
            targetType: "frequency",
            targetId: row.id,
            reason: "spam",
          }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(`/frequencies/${row.id}/block-author`, {
          method: "POST",
          headers: h,
        })
      ).status,
    ).toBe(200);
    expect(JSON.stringify(await exportAccount(db, viewer.userId))).toContain(
      track.id,
    );
    expect(
      (
        await request(`/frequencies/${row.id}/resonate`, {
          method: "PUT",
          headers: h,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(`/frequencies/${row.id}/resonate`, {
          method: "DELETE",
          headers: h,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(`/frequencies/${row.id}/resonate`, {
          method: "DELETE",
          headers: h,
        })
      ).status,
    ).toBe(200);
    await deleteAccount(db, viewer.userId);
    expect(
      (
        await db
          .prepare("SELECT count(*) AS n FROM saved_tracks WHERE user_id=?")
          .bind(viewer.userId)
          .first<{ n: number }>()
      )?.n,
    ).toBe(0);
    expect(
      (
        await db
          .prepare(
            "SELECT count(*) AS n FROM blocks WHERE blocker_id=? AND blocked_id=?",
          )
          .bind(viewer.userId, owner.userId)
          .first<{ n: number }>()
      )?.n,
    ).toBe(0);
  });
});
