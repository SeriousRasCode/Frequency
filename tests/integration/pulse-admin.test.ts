import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { app, type Bindings } from "../../src/server/app";
import { createGuest, deleteAccount } from "../../src/server/repositories/auth";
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
      .map((s) => s.trim())
      .filter(Boolean))
      await db.prepare(statement).run();
  trackId = (
    await createManualTrack(db, {
      title: `Pulse ${crypto.randomUUID()}`,
      artists: ["Pulse Artist"],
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
        Origin: origin,
        ...(session
          ? {
              Cookie: `frequency_session=${session.token}`,
              "X-CSRF-Token": session.csrf,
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
async function account(role: "guest" | "moderator" | "admin" = "guest") {
  const guest = await createGuest(db);
  const csrf = "csrf-test";
  await db
    .prepare("UPDATE sessions SET csrf_hash=? WHERE token_hash=?")
    .bind(await sha256(csrf), await sha256(guest.token))
    .run();
  if (role !== "guest")
    await db
      .prepare("UPDATE users SET role=? WHERE id=?")
      .bind(role, guest.userId)
      .run();
  return { ...guest, csrf };
}
describe("Pulse and Admin on local D1", () => {
  it("suppresses small cohorts and reconciles privacy, removal and deletion", async () => {
    const start = Date.now() - 1000;
    const posts: { id: string; userId: string }[] = [];
    for (let i = 0; i < 10; i++) {
      const user = await account();
      const id = crypto.randomUUID();
      const now = start + i;
      await db
        .prepare(
          "INSERT INTO frequencies(id,user_id,track_id,visibility,status,created_at,expires_at,updated_at) VALUES(?,?,?,'anonymous','published',?,?,?)",
        )
        .bind(id, user.userId, trackId, now, now + 86400000, now)
        .run();
      await db
        .prepare(
          "INSERT INTO frequency_moods(frequency_id,mood_id) VALUES(?,'peaceful')",
        )
        .bind(id)
        .run();
      posts.push({ id, userId: user.userId });
    }
    const pulse = async () =>
      (await (await request("/pulse/today")).json()).data;
    expect((await pulse()).total).toBe(10);
    expect((await pulse()).moods[0].key).toBe("peaceful");
    expect((await pulse()).moods[0].label).toBe("Peaceful");
    expect((await pulse()).tracks[0].label).toContain("Pulse");
    expect(
      (await (await request("/pulse/today?locale=am")).json()).data.moods[0]
        .label,
    ).not.toBe("peaceful");
    await db
      .prepare("UPDATE frequencies SET visibility='private' WHERE id=?")
      .bind(posts[0]!.id)
      .run();
    expect((await pulse()).total).toBeNull();
    expect((await pulse()).moods).toEqual([]);
    await db
      .prepare("UPDATE frequencies SET visibility='anonymous' WHERE id=?")
      .bind(posts[0]!.id)
      .run();
    expect((await pulse()).total).toBe(10);
    await db
      .prepare("UPDATE frequencies SET status='removed' WHERE id=?")
      .bind(posts[0]!.id)
      .run();
    expect((await pulse()).total).toBeNull();
    await db
      .prepare("UPDATE frequencies SET status='published' WHERE id=?")
      .bind(posts[0]!.id)
      .run();
    await db
      .prepare("DELETE FROM frequency_moods WHERE frequency_id=?")
      .bind(posts[0]!.id)
      .run();
    await db
      .prepare("DELETE FROM frequencies WHERE id=?")
      .bind(posts[0]!.id)
      .run();
    expect((await pulse()).tracks).toEqual([]);
  });
  it("enforces roles and audits moderation and restrictions", async () => {
    const reporter = await account();
    const moderator = await account("moderator");
    const administrator = await account("admin");
    expect(
      (await request("/admin/reports?reason=review", reporter)).status,
    ).toBe(403);
    expect((await request("/admin/reports", moderator)).status).toBe(400);
    const target = await db
      .prepare("SELECT id FROM frequencies LIMIT 1")
      .first<{ id: string }>();
    const reportId = crypto.randomUUID();
    await db
      .prepare(
        "INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES(?,?,'frequency',?,'spam',?)",
      )
      .bind(reportId, reporter.userId, target!.id, Date.now())
      .run();
    const queue = await request("/admin/reports?reason=review", moderator);
    expect(queue.status).toBe(200);
    expect(
      (await queue.json()).data.items.some(
        (r: { id: string }) => r.id === reportId,
      ),
    ).toBe(true);
    expect(
      (
        await request(
          `/admin/reports/${reportId}/resolve?type=frequency`,
          reporter,
          "POST",
          { action: "remove", reason: "Confirmed spam" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          `/admin/reports/${reportId}/resolve?type=frequency`,
          moderator,
          "POST",
          { action: "remove", reason: "Confirmed spam" },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await db
          .prepare("SELECT status FROM frequencies WHERE id=?")
          .bind(target!.id)
          .first<{ status: string }>()
      )?.status,
    ).toBe("removed");
    expect(
      (
        await request(`/admin/users/${reporter.userId}`, moderator, "PATCH", {
          restrictedUntil: Date.now() + 3600000,
          reason: "Repeated spam",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          `/admin/users/${reporter.userId}`,
          administrator,
          "PATCH",
          { restrictedUntil: Date.now() + 3600000, reason: "Repeated spam" },
        )
      ).status,
    ).toBe(200);
    expect(
      (await request(`/saved-tracks/${trackId}`, reporter, "PUT")).status,
    ).toBe(403);
    const audits = await db
      .prepare(
        "SELECT action FROM audit_logs ORDER BY created_at DESC LIMIT 10",
      )
      .all<{ action: string }>();
    expect(audits.results.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        "view_reports",
        "report_remove",
        "user_restriction",
      ]),
    );
    await deleteAccount(db, reporter.userId);
    await deleteAccount(db, administrator.userId);
    const audit = await db
      .prepare(
        "SELECT actor_id AS actorId FROM audit_logs WHERE action='user_restriction' AND entity_id='deleted' LIMIT 1",
      )
      .first<{ actorId: string | null }>();
    expect(audit?.actorId).toBeNull();
  });
  it("guards catalog corrections, duplicate merge and translations", async () => {
    const outsider = await account();
    const administrator = await account("admin");
    expect(
      (
        await request(`/admin/tracks/${trackId}`, outsider, "PATCH", {
          title: "Changed",
          reason: "Catalog fix",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`/admin/tracks/${trackId}`, administrator, "PATCH", {
          title: "Pulse corrected",
          reason: "Catalog fix",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await db
          .prepare("SELECT normalized_title AS title FROM tracks WHERE id=?")
          .bind(trackId)
          .first<{ title: string }>()
      )?.title,
    ).toBe("pulse corrected");
    expect(
      (
        await request("/admin/moods/peaceful", administrator, "PUT", {
          en: "Peaceful",
          am: "ሰላማዊ",
          reason: "Reviewed translation",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await db
          .prepare(
            "SELECT label FROM mood_translations WHERE mood_id='peaceful' AND locale='am'",
          )
          .first<{ label: string }>()
      )?.label,
    ).toBe("ሰላማዊ");
    const source = (
      await createManualTrack(db, {
        title: `Duplicate ${crypto.randomUUID()}`,
        artists: ["A"],
      })
    ).id;
    const target = (
      await createManualTrack(db, {
        title: `Target ${crypto.randomUUID()}`,
        artists: ["A"],
      })
    ).id;
    expect(
      (
        await request("/admin/tracks/merge", administrator, "POST", {
          sourceId: trackId,
          targetId: target,
          reason: "Review duplicate",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await request("/admin/tracks/merge", administrator, "POST", {
          sourceId: source,
          targetId: target,
          reason: "Review duplicate",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await db
          .prepare("SELECT status FROM tracks WHERE id=?")
          .bind(source)
          .first<{ status: string }>()
      )?.status,
    ).toBe("removed");
  });
});
