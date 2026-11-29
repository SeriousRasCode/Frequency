import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:8787";
test("letter preview stays generic and share card exports an original PNG", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const preview = await request.get("/letter/invalid-token");
  expect(preview.status()).toBe(200);
  const html = await preview.text();
  expect(html).toContain("A song letter on Frequency");
  expect(html).not.toContain("Only the recipient sees this");
  await page.goto("/letter/invalid-token");
  await expect(page.getByText("This letter is unavailable.")).toBeVisible();
  const guest = await page.request.post("/api/v1/auth/guest", {
    headers: { Origin: origin },
  });
  expect(guest.status()).toBe(201);
  const csrf = (await guest.json()).data.csrfToken as string;
  const title = `Card ${crypto.randomUUID()}`;
  const track = await page.request.post("/api/v1/tracks/manual", {
    headers: { Origin: origin, "X-CSRF-Token": csrf },
    data: { title, artists: ["Local Artist"] },
  });
  expect(track.status()).toBe(201);
  await page.goto("/create");
  await page.getByLabel("Song or artist").fill(title);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(title) }).click();
  await expect(page.getByRole("heading", { name: "Share card" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save PNG" }).click();
  expect((await download).suggestedFilename()).toBe("frequency-square.png");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
