import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { app, type Bindings } from "../../src/server/app";
import {
  createGuest,
  deleteAccount,
  exportAccount,
  finishGoogleSignIn,
  readSession,
} from "../../src/server/repositories/auth";
import { sha256 } from "../../src/server/services/security";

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
    "0011_match_idempotency.sql",
  ])
    for (const statement of readFileSync(`migrations/${file}`, "utf8")
      .split(";")
      .map((value) => value.trim())
      .filter(Boolean))
      await db.prepare(statement).run();
});
afterAll(async () => {
  if (dispose) await dispose();
});
type Identity = { token: string; csrf: string; userId: string };
function request(
  path: string,
  session?: Identity,
  method = "GET",
  body?: object,
  key?: string,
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
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
    {
      DB: db,
      ASSETS: { fetch: () => Promise.resolve(new Response()) } as Fetcher,
    } as Bindings,
  );
}
async function registered(): Promise<Identity> {
  const guest = await createGuest(db);
  const result = await finishGoogleSignIn(
    db,
    {
      sub: crypto.randomUUID(),
      email: `${crypto.randomUUID()}@test.example`,
      name: "Person",
    },
    await readSession(db, guest.token),
  );
  if (result.collision) throw Error("collision");
  const csrf = crypto.randomUUID();
  await db
    .prepare("UPDATE sessions SET csrf_hash=? WHERE token_hash=?")
    .bind(await sha256(csrf), await sha256(result.token))
    .run();
  return { token: result.token, csrf, userId: result.userId };
}
async function make(creator: Identity) {
  const response = await request("/matches", creator, "POST");
  expect(response.status).toBe(201);
  const { url, id } = (await response.json()).data as {
    url: string;
    id: string;
  };
  return { token: url.split("/").at(-1)!, id };
}
function answers(
  questions: { id: string; options: { id: string }[] }[],
  offset = 0,
) {
  return questions.map((question) => ({
    questionId: question.id,
    answerId: question.options[offset]?.id ?? question.options[0].id,
  }));
}

describe("Frequency Match on local D1", () => {
  it("limits capacity, hides results, validates immutable answers, and withdraws consent", async () => {
    const creator = await registered();
    const partner = await registered();
    const outsider = await registered();
    const guest = await createGuest(db);
    expect((await request("/matches", guest, "POST")).status).toBe(403);
    const { token, id } = await make(creator);
    const path = `/matches/${token}`;
    const stored = await db
      .prepare("SELECT token_hash AS hash FROM matches WHERE id=?")
      .bind(id)
      .first<{ hash: string }>();
    expect(stored?.hash).toBe(await sha256(token));
    const publicRead = await request(path);
    expect(publicRead.status).toBe(200);
    const challenge = (await publicRead.json()).data as {
      questions: { id: string; options: { id: string }[] }[];
      joined: boolean;
    };
    expect(challenge.questions).toHaveLength(12);
    expect(challenge.joined).toBe(false);
    expect(JSON.stringify(challenge)).not.toContain(creator.userId);
    expect(JSON.stringify(challenge)).not.toContain(token);
    expect((await request(`${path}/results`, outsider)).status).toBe(404);
    expect((await request(`${path}/join`, guest, "POST")).status).toBe(403);
    expect((await request(`${path}/join`, partner, "POST")).status).toBe(200);
    expect((await request(`${path}/join`, outsider, "POST")).status).toBe(409);
    const responseBefore = await request(`${path}/results`, creator);
    expect((await responseBefore.json()).data.ready).toBe(false);
    const valid = answers(challenge.questions);
    const duplicate = valid.map((answer) => ({
      ...answer,
      questionId: valid[0].questionId,
    }));
    expect(
      (
        await request(`${path}/answers`, creator, "POST", {
          version: 1,
          consent: true,
          answers: duplicate,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(`${path}/answers`, creator, "POST", {
          version: 1,
          consent: false,
          answers: valid,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(`${path}/answers`, creator, "POST", {
          version: 1,
          consent: true,
          answers: valid,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(`${path}/answers`, creator, "POST", {
          version: 1,
          consent: true,
          answers: valid,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(`${path}/answers`, partner, "POST", {
          version: 1,
          consent: true,
          answers: answers(challenge.questions, 1),
        })
      ).status,
    ).toBe(200);
    const result = (await (await request(`${path}/results`, creator)).json())
      .data as {
      ready: boolean;
      overall: number;
      categories: { score: number }[];
    };
    expect(result.ready).toBe(true);
    expect(result.overall).toBe(0);
    expect(result.categories).toHaveLength(4);
    expect(JSON.stringify(result)).not.toContain(partner.userId);
    expect((await request(`${path}/consent`, partner, "DELETE")).status).toBe(
      200,
    );
    expect(
      (await (await request(`${path}/results`, creator)).json()).data,
    ).toEqual({ ready: false });
    const exported = JSON.stringify(await exportAccount(db, creator.userId));
    expect(exported).toContain("taste-1");
    expect(exported).not.toContain(token);
    await deleteAccount(db, creator.userId);
    expect((await request(path)).status).toBe(404);
  });
  it("rejects expiry at the exact boundary and leaves no answer rows", async () => {
    const creator = await registered();
    const { token, id } = await make(creator);
    const challenge = (await (await request(`/matches/${token}`)).json())
      .data as { questions: { id: string; options: { id: string }[] }[] };
    await db
      .prepare("UPDATE matches SET expires_at=? WHERE id=?")
      .bind(Date.now(), id)
      .run();
    expect((await request(`/matches/${token}`)).status).toBe(404);
    expect(
      (
        await request(`/matches/${token}/answers`, creator, "POST", {
          version: 1,
          consent: true,
          answers: answers(challenge.questions),
        })
      ).status,
    ).toBe(404);
    const count = await db
      .prepare(
        "SELECT COUNT(*) AS total FROM match_answers a JOIN match_participants p ON p.id=a.participant_id WHERE p.match_id=?",
      )
      .bind(id)
      .first<{ total: number }>();
    expect(count?.total).toBe(0);
  });
  it("admits exactly one partner under simultaneous joins", async () => {
    const creator = await registered();
    const contenders = await Promise.all([registered(), registered()]);
    const { token, id } = await make(creator);
    const responses = await Promise.all(
      contenders.map((person) =>
        request(`/matches/${token}/join`, person, "POST"),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const count = await db
      .prepare(
        "SELECT COUNT(*) AS total FROM match_participants WHERE match_id=?",
      )
      .bind(id)
      .first<{ total: number }>();
    expect(count?.total).toBe(2);
  });
  it("rejects a repeated creation key without issuing another private link", async () => {
    const creator = await registered();
    const key = crypto.randomUUID();
    const first = await request("/matches", creator, "POST", undefined, key);
    expect(first.status).toBe(201);
    const second = await request("/matches", creator, "POST", undefined, key);
    expect(second.status).toBe(409);
    expect(JSON.stringify(await second.json())).not.toContain("/match/");
    const count = await db
      .prepare(
        "SELECT COUNT(*) AS total FROM matches WHERE creator_id=? AND idempotency_key=?",
      )
      .bind(creator.userId, key)
      .first<{ total: number }>();
    expect(count?.total).toBe(1);
  });
});
