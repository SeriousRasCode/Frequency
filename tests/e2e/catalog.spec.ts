import { test, expect } from "@playwright/test";

test("catalog search and reviewed taxonomy work locally", async ({
  page,
  request,
}) => {
  await page.goto("/explore");
  await expect(page.getByRole("heading", { name: "Explore" })).toBeVisible();
  await page.getByLabel("Song or artist").fill("tizita");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText(/No songs found yet/)).toBeVisible();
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

test("a new visitor can add a missing song and find it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/explore");
  const title = `Missing song ${crypto.randomUUID()}`;
  await page.getByLabel("Song or artist").fill(title);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("No songs found yet.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Find this recording on MusicBrainz/ }),
  ).toHaveAttribute("href", /musicbrainz\.org\/search\?/);
  await page.getByLabel("Song title").fill(title);
  await page.getByLabel("Artist", { exact: true }).fill("A new artist");
  await page.getByRole("button", { name: "Add song" }).click();
  await expect(
    page.getByText("Song added to the local catalog."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Mobile navigation" }),
  ).toBeInViewport();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
});
