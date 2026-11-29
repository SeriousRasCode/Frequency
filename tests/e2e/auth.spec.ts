import { expect, request as playwrightRequest, test } from "@playwright/test";

const origin = "http://127.0.0.1:8787";

test("guest session, preferences, export, CSRF, and logout", async ({
  request,
}) => {
  const guest = await request.post("/api/v1/auth/guest", {
    headers: { Origin: origin },
  });
  expect(guest.status()).toBe(201);
  expect(guest.headers()["set-cookie"]).toContain("HttpOnly");
  expect(guest.headers()["set-cookie"]).toContain("SameSite=Lax");
  const created = await guest.json();
  const id = created.data.user.id;
  const token = created.data.csrfToken;
  expect((await request.get("/api/v1/me")).status()).toBe(200);
  expect(
    (
      await request.patch("/api/v1/me/preferences", {
        headers: { Origin: origin },
        data: { locale: "am" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.patch("/api/v1/me/preferences", {
        headers: { Origin: "https://evil.example", "X-CSRF-Token": token },
        data: { locale: "am" },
      })
    ).status(),
  ).toBe(403);
  const updated = await request.patch("/api/v1/me/preferences", {
    headers: { Origin: origin, "X-CSRF-Token": token },
    data: { locale: "am", timezone: "Africa/Addis_Ababa" },
  });
  expect(updated.status()).toBe(200);
  expect((await updated.json()).data.user.preferences.locale).toBe("am");
  const exportResponse = await request.get("/api/v1/me/export");
  expect(exportResponse.status()).toBe(200);
  expect((await exportResponse.json()).data.user.id).toBe(id);
  const logout = await request.post("/api/v1/auth/logout", {
    headers: { Origin: origin, "X-CSRF-Token": token },
  });
  expect(logout.status()).toBe(200);
  expect((await request.get("/api/v1/me")).status()).toBe(401);
});

test("manual track requires a session and stays deduplicated", async ({
  request,
}) => {
  const guest = await request.post("/api/v1/auth/guest", {
    headers: { Origin: origin },
  });
  const token = (await guest.json()).data.csrfToken;
  const title = `Phase Four ${crypto.randomUUID()}`;
  const body = { title, artists: ["Local Artist"] };
  const first = await request.post("/api/v1/tracks/manual", {
    headers: { Origin: origin, "X-CSRF-Token": token },
    data: body,
  });
  const second = await request.post("/api/v1/tracks/manual", {
    headers: { Origin: origin, "X-CSRF-Token": token },
    data: body,
  });
  expect(first.status()).toBe(201);
  expect(second.status()).toBe(201);
  expect((await first.json()).data.id).toBe((await second.json()).data.id);
});

test("profile offers a real guest sign in", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/profile");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByText("Guest account")).toBeVisible();
  await page.getByLabel("Display name").fill("A listener");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue("A listener");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("Google is clearly unavailable without local credentials", async ({
  request,
  page,
}) => {
  const config = await request.get("/api/v1/auth/config");
  if ((await config.json()).data.googleAvailable) return;
  expect((await request.get("/api/v1/auth/google")).status()).toBe(503);
  await page.goto("/profile");
  await expect(
    page.getByText("Google sign in is not configured here yet."),
  ).toBeVisible();
});

test("account endpoints ignore another account ID", async ({ request }) => {
  const other = await playwrightRequest.newContext({ baseURL: origin });
  try {
    const first = await request.post("/api/v1/auth/guest", {
      headers: { Origin: origin },
    });
    const second = await other.post("/api/v1/auth/guest", {
      headers: { Origin: origin },
    });
    const firstData = await first.json();
    const secondData = await second.json();
    const secondId = secondData.data.user.id;
    await other.patch("/api/v1/me", {
      headers: { Origin: origin, "X-CSRF-Token": secondData.data.csrfToken },
      data: { displayName: "Other private name" },
    });
    const attempted = await request.get(`/api/v1/me/export?userId=${secondId}`);
    expect((await attempted.json()).data.user.id).toBe(firstData.data.user.id);
    expect(JSON.stringify(await attempted.json())).not.toContain(
      "Other private name",
    );
    const deletion = await request.delete(`/api/v1/me?userId=${secondId}`, {
      headers: { Origin: origin, "X-CSRF-Token": firstData.data.csrfToken },
      data: { confirmation: "DELETE" },
    });
    expect(deletion.status()).toBe(200);
    expect((await other.get("/api/v1/me")).status()).toBe(200);
  } finally {
    await other.dispose();
  }
});
