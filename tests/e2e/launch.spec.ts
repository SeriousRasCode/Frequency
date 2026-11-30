import { expect, test } from "@playwright/test";

test("offline shell keeps an unpublished local draft and never caches API data", async ({
  page,
}) => {
  await page.goto("/create");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);
  await page
    .getByLabel("A thought (optional, 300 characters)")
    .fill("Only on this device");
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("frequency.compose-draft.v1")),
    )
    .toContain("Only on this device");
  await page.context().setOffline(true);
  await page.reload();
  await expect(
    page.getByLabel("A thought (optional, 300 characters)"),
  ).toHaveValue("Only on this device");
  expect(
    await page.evaluate(async () => {
      try {
        await fetch("/api/v1/me");
        return true;
      } catch {
        return false;
      }
    }),
  ).toBe(false);
  const cachedPaths = await page.evaluate(async () => {
    const names = await caches.keys();
    const entries = await Promise.all(
      names.map(async (name) =>
        (await (await caches.open(name)).keys()).map(
          (request) => new URL(request.url).pathname,
        ),
      ),
    );
    return entries.flat();
  });
  expect(cachedPaths).not.toContain("/api/v1/me");
  await page.context().setOffline(false);
  await page.goto("/profile");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("frequency.compose-draft.v1")),
    )
    .toBeNull();
});

test("static responses carry security headers and the install manifest", async ({
  request,
}) => {
  const shell = await request.get("/");
  expect(shell.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  expect(shell.headers()["referrer-policy"]).toBe("no-referrer");
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  expect((await manifest.json()).display).toBe("standalone");
  const worker = await request.get("/sw.js");
  expect(worker.headers()["cache-control"]).toBe("no-store");
});

test("compose remains keyboard visible, motion safe and readable in Amharic", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/create");
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "አማርኛ" }).click();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).scrollBehavior,
    ),
  ).toBe("auto");
  const input = page.locator("#frequency-track-search");
  await input.focus();
  expect(
    await input.evaluate((node) => getComputedStyle(node).outlineStyle),
  ).not.toBe("none");
});

test("policy drafts show the supplied operator contact in both languages", async ({
  page,
}) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "tedroszion@gmail.com" }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "አማርኛ" }).click();
  await expect(page.getByRole("heading", { name: "ግላዊነት" })).toBeVisible();
  await page.goto("/terms");
  await expect(page.getByRole("heading", { name: "ውሎች" })).toBeVisible();
});
