import { test, expect } from "@playwright/test";

test("catalog search and reviewed taxonomy work locally", async ({
  page,
  request,
}) => {
  await page.goto("/explore");
  await expect(page.getByRole("heading", { name: "Explore" })).toBeVisible();
  await page.getByLabel("Song or artist").fill("tizita");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("status")).toContainText("No tracks found");
  const moods = await request.get("/api/v1/moods?locale=am");
  expect(moods.ok()).toBeTruthy();
  expect((await moods.json()).data.items).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: "reflective" })]),
  );
  const manual = await request.post("/api/v1/tracks/manual", {
    data: { title: "Test", artists: ["Artist"] },
  });
  expect(manual.status()).toBe(401);
});
