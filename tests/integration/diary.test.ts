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
  byId,
  publish,
  updateFrequency,
} from "../../src/server/repositories/frequencies";
import { dayStart, localDate } from "../../src/server/services/calendar";

let db: D1Database;
let dispose: () => Promise<void>;
let trackId: string;
let secondId: string;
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
      title: `Diary ${crypto.randomUUID()}`,
      artists: ["Artist"],
    })
  ).id;
  secondId = (
    await createManualTrack(db, {
      title: `Diary ${crypto.randomUUID()}`,
      artists: ["Artist"],
    })
  ).id;
});
afterAll(async () => {
  if (dispose) await dispose();
});
function request(
  path: string,
  guest?: { token: string; csrf: string },
  method = "GET",
  body?: object,
) {
  return app.request(
    `${origin}/api/v1${path}`,
    {
      method,
      headers: {
        ...(guest
          ? {
              Cookie: `frequency_session=${guest.token}`,
              Origin: origin,
              "X-CSRF-Token": guest.csrf,
            }
          : {}),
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
describe("diary and collections on local D1", () => {
  it("groups calendar dates at timezone and DST boundaries", () => {
    expect(
      localDate(Date.parse("2026-11-28T22:30:00Z"), "Africa/Nairobi"),
    ).toBe("2026-11-29");
    expect(dayStart("2026-11-29", "Africa/Nairobi")).toBe(
      Date.parse("2026-11-28T21:00:00Z"),
    );
    expect(dayStart("2026-03-08", "America/New_York")).toBe(
      Date.parse("2026-03-08T05:00:00Z"),
    );
    expect(dayStart("2026-03-09", "America/New_York")).toBe(
      Date.parse("2026-03-09T04:00:00Z"),
    );
  });
  it("keeps archived notes owner-only, filters local days, and persists guest history", async () => {
    const guest = await createGuest(db),
      other = await createGuest(db);
    await db
      .prepare(
        "UPDATE user_preferences SET timezone='Africa/Nairobi' WHERE user_id=?",
      )
      .bind(guest.userId)
      .run();
    const first = (
      await publish(
        db,
        guest.userId,
        {
          trackId,
          moodIds: ["peaceful"],
          thought: "First",
          visibility: "private",
        },
        null,
        null,
      )
    ).row;
    await db
      .prepare("UPDATE frequencies SET created_at=?,expires_at=? WHERE id=?")
      .bind(
        Date.parse("2026-11-28T22:30:00Z"),
        Date.parse("2026-11-29T22:30:00Z"),
        first.id,
      )
      .run();
    const second = (
      await publish(
        db,
        guest.userId,
        { trackId: secondId, moodIds: ["reflective"], visibility: "anonymous" },
        null,
        null,
      )
    ).row;
    await updateFrequency(
      db,
      first.id,
      guest.userId,
      (await byId(db, first.id))!.version,
      { privateNote: "Only mine" },
    );
    const page = await request("/diary?from=2026-11-29&to=2026-11-29", guest);
    expect(page.status).toBe(200);
    const items = (
      (await page.json()) as {
        data: {
          items: { id: string; privateNote: string; localDate: string }[];
        };
      }
    ).data.items;
    expect(items.map((x) => x.id)).toContain(first.id);
    expect(items.find((x) => x.id === first.id)?.privateNote).toBe("Only mine");
    expect(items.find((x) => x.id === first.id)?.localDate).toBe("2026-11-29");
    expect((await request("/diary", other)).status).toBe(200);
    expect(
      JSON.stringify(await (await request("/diary", other)).json()),
    ).not.toContain(first.id);
    expect((await request("/diary")).status).toBe(401);
    const month = await request("/diary/calendar?month=2026-11", guest);
    expect(
      ((await month.json()) as { data: { days: { date: string }[] } }).data
        .days,
    ).toContainEqual(expect.objectContaining({ date: "2026-11-29" }));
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
    expect(JSON.stringify(await exportAccount(db, guest.userId))).toContain(
      first.id,
    );
    expect(second.id).toBeTruthy();
  });
  it("enforces collection IDOR, ordering, export and account deletion", async () => {
    const owner = await createGuest(db),
      other = await createGuest(db);
    const created = await request("/collections", owner, "POST", {
      title: "Quiet songs",
    });
    expect(created.status).toBe(201);
    const id = ((await created.json()) as { data: { id: string } }).data.id;
    expect(
      (await request(`/collections/${id}`, other, "PATCH", { title: "Stolen" }))
        .status,
    ).toBe(404);
    expect(
      (await request(`/collections/${id}/tracks`, other, "POST", { trackId }))
        .status,
    ).toBe(404);
    expect(
      (
        await request(`/collections/${id}/order`, other, "PUT", {
          trackIds: [],
        })
      ).status,
    ).toBe(404);
    expect((await request(`/collections/${id}`, other, "DELETE")).status).toBe(
      404,
    );
    expect(
      (await request(`/collections/${id}/tracks`, owner, "POST", { trackId }))
        .status,
    ).toBe(200);
    expect(
      (
        await request(`/collections/${id}/tracks`, owner, "POST", {
          trackId: secondId,
        })
      ).status,
    ).toBe(200);
    const reordered = await request(`/collections/${id}/order`, owner, "PUT", {
      trackIds: [secondId, trackId],
    });
    expect(reordered.status).toBe(200);
    expect(
      (
        (await reordered.json()) as {
          data: { tracks: { track: { id: string } }[] };
        }
      ).data.tracks.map((x) => x.track.id),
    ).toEqual([secondId, trackId]);
    expect(
      (
        await request(`/collections/${id}/order`, owner, "PUT", {
          trackIds: [trackId],
        })
      ).status,
    ).toBe(409);
    expect(JSON.stringify(await exportAccount(db, owner.userId))).toContain(
      "Quiet songs",
    );
    await deleteAccount(db, owner.userId);
    expect(
      await db.prepare("SELECT 1 FROM collections WHERE id=?").bind(id).first(),
    ).toBeNull();
  });
});
