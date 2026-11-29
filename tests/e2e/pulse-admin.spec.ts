import { expect, test } from "@playwright/test";

test("Pulse reflects current aggregates and admin denies nonstaff", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pulse");
  await expect(
    page.getByRole("heading", { name: "Pulse", exact: true }),
  ).toBeVisible();
  const response = await page.request.get("/api/v1/pulse/today");
  expect(response.status()).toBe(200);
  const payload = await response.json();
  if (payload.data.total === null)
    await expect(
      page.getByText("Too few people to show this result yet.").first(),
    ).toBeVisible();
  else {
    expect(payload.data.total).toBeGreaterThanOrEqual(10);
    await expect(page.getByText(/\d+ people shared today/)).toBeVisible();
  }
  await page.goto("/admin");
  await expect(page.getByText("Staff access is required.")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
