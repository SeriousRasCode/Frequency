import { expect, test } from "@playwright/test";

test("serves frontend and same-origin health API", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Different lives.*Same wavelength/i }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Connection ready");
  const response = await page.request.get("/api/v1/health");
  expect(response.ok()).toBeTruthy();
});

test("unknown API route does not return the app shell", async ({ request }) => {
  const response = await request.get("/api/v1/not-here");
  expect(response.status()).toBe(404);
  expect(response.headers()["content-type"]).toContain("application/json");
});
