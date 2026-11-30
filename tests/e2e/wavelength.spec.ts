import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:8787";
test("real shared moment can be filtered, resonated, saved and blocked", async ({
  browser,
}) => {
  const author = await browser.newContext();
  const authorApi = author.request;
  const guest = await authorApi.post("/api/v1/auth/guest", {
    headers: { Origin: origin },
  });
  const csrf = (await guest.json()).data.csrfToken as string;
  const title = `Wavelength ${crypto.randomUUID()}`;
  const track = await authorApi.post("/api/v1/tracks/manual", {
    headers: { Origin: origin, "X-CSRF-Token": csrf },
    data: { title, artists: ["Local Artist"] },
  });
  const trackId = (await track.json()).data.id as string;
  const frequency = await authorApi.post("/api/v1/frequencies", {
    headers: { Origin: origin, "X-CSRF-Token": csrf },
    data: { trackId, moodIds: ["peaceful"], visibility: "anonymous" },
  });
  expect(frequency.status()).toBe(201);
  const viewer = await browser.newContext();
  const page = await viewer.newPage();
  const viewerGuest = await viewer.request.post("/api/v1/auth/guest", {
    headers: { Origin: origin },
  });
  expect(viewerGuest.status()).toBe(201);
  await page.goto("/explore");
  await page.getByRole("combobox", { name: "Feeling" }).click();
  await page.getByRole("option", { name: "Peaceful" }).click();
  await expect(page.getByRole("link", { name: title }).first()).toBeVisible();
  await page.getByRole("button", { name: "Resonate" }).first().click();
  await expect(
    page.getByRole("button", { name: "Undo resonance" }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save song" }).first().click();
  await expect
    .poll(async () => {
      const saved = await viewer.request.get("/api/v1/saved-tracks");
      return (await saved.json()).data.items.some(
        (item: { id: string }) => item.id === trackId,
      );
    })
    .toBe(true);
  await page.getByRole("button", { name: "Block author" }).first().click();
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
  await author.close();
  await viewer.close();
});
