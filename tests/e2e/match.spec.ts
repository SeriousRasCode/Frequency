import { expect, test } from "@playwright/test";

test("Match invitation stays private and guest cannot create one", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/match");
  await expect(
    page.getByRole("heading", { name: "Frequency Match" }),
  ).toBeVisible();
  await expect(
    page.getByText(/results appear only when both people consent/i),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create an invitation" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Sign in first" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.goto("/match/invalid-token");
  await expect(
    page.getByText("This invitation is unavailable or has expired."),
  ).toBeVisible();
  const html = await (await page.request.get("/match/invalid-token")).text();
  expect(html).not.toContain("questionId");
});
