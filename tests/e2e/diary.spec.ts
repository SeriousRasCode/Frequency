import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:8787";
test("private diary notes, calendar, saved songs and collection order work at mobile width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const guest = await page.request.post("/api/v1/auth/guest", {
    headers: { Origin: origin },
  });
  expect(guest.status()).toBe(201);
  const csrf = (await guest.json()).data.csrfToken as string;
  const songs = [] as { id: string; title: string }[];
  for (const index of [1, 2]) {
    const title = `Diary E2E ${index} ${crypto.randomUUID()}`;
    const response = await page.request.post("/api/v1/tracks/manual", {
      headers: { Origin: origin, "X-CSRF-Token": csrf },
      data: { title, artists: ["Local Artist"] },
    });
    expect(response.status()).toBe(201);
    songs.push((await response.json()).data as { id: string; title: string });
  }
  const publish = await page.request.post("/api/v1/frequencies", {
    headers: { Origin: origin, "X-CSRF-Token": csrf },
    data: {
      trackId: songs[0]!.id,
      moodIds: ["peaceful"],
      visibility: "private",
      thought: "A real memory",
    },
  });
  expect(publish.status()).toBe(201);
  await page.goto("/diary");
  await expect(page.getByText(songs[0]!.title)).toBeVisible();
  await page.getByLabel("Private note (only you)").fill("Kept here");
  await page.getByRole("button", { name: "Save private note" }).click();
  await expect(page.getByRole("status").getByText("Saved.")).toBeVisible();
  await page.getByLabel("Song", { exact: true }).fill(songs[0]!.title);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(songs[0]!.title) }).click();
  await expect(page.getByText(`Song: ${songs[0]!.title}`)).toBeVisible();
  await page.goto("/diary/calendar");
  await expect(page.getByRole("heading", { name: "This month" })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  for (const song of songs) {
    const freshCsrf = (
      await (await page.request.get("/api/v1/auth/csrf")).json()
    ).data.csrfToken as string;
    expect(
      (
        await page.request.put(`/api/v1/saved-tracks/${song.id}`, {
          headers: { Origin: origin, "X-CSRF-Token": freshCsrf },
        })
      ).status(),
    ).toBe(200);
  }
  await page.goto("/collections");
  await expect(page.getByText(songs[0]!.title)).toBeVisible();
  await page.getByLabel("Collection title").first().fill("Late night");
  await page.getByRole("button", { name: "Create collection" }).click();
  await expect(page.getByRole("heading", { name: "Late night" })).toBeVisible();
  for (const song of songs) {
    await page.getByRole("combobox", { name: "Add a saved song" }).click();
    await page.getByRole("option", { name: song.title }).click();
    await page.getByRole("button", { name: "Add song" }).click();
    await expect(
      page.getByRole("button", { name: `Move up ${song.title}` }),
    ).toBeVisible();
  }
  await page
    .getByRole("button", { name: `Move up ${songs[1]!.title}` })
    .click();
  await expect
    .poll(async () => {
      const response = await page.request.get("/api/v1/collections");
      return (await response.json()).data.items[0].tracks[0].track.id as string;
    })
    .toBe(songs[1]!.id);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
