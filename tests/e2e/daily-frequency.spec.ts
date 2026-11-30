import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:8787";

test("guest composes, replaces, edits, and deletes a frequency", async ({
  page,
}) => {
  const request = page.request;
  const guest = await request.post("/api/v1/auth/guest", {
    headers: { Origin: origin },
  });
  expect(guest.status()).toBe(201);
  const csrf = (await guest.json()).data.csrfToken as string;
  const title = `Daily ${crypto.randomUUID()}`;
  const track = await request.post("/api/v1/tracks/manual", {
    headers: { Origin: origin, "X-CSRF-Token": csrf },
    data: { title, artists: ["Local Artist"] },
  });
  expect(track.status()).toBe(201);
  await page.goto("/create");
  await page.getByLabel("Song or artist").fill(title);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: new RegExp(title) }).click();
  await page.getByLabel("Peaceful").check();
  await page
    .getByLabel("A thought (optional, 300 characters)")
    .fill("First feeling");
  await page.getByRole("button", { name: "Publish frequency" }).click();
  await expect(
    page.getByRole("heading", { name: "Your active frequency" }),
  ).toBeVisible();
  const first = await request.get("/api/v1/frequencies/active");
  const firstId = (await first.json()).data.id as string;
  await page
    .getByLabel("A thought (optional, 300 characters)")
    .fill("Second feeling");
  await page.getByRole("button", { name: "Replace active frequency" }).click();
  await expect
    .poll(async () => {
      const response = await request.get("/api/v1/frequencies/active");
      return (await response.json()).data.id as string;
    })
    .not.toBe(firstId);
  const second = await request.get("/api/v1/frequencies/active");
  const secondId = (await second.json()).data.id as string;
  const archived = await request.get(`/api/v1/frequencies/${firstId}`);
  expect((await archived.json()).data.status).toBe("archived");
  await page.getByRole("button", { name: "Load for editing" }).click();
  await page.getByLabel("Private note (only you)").fill("A private memory");
  await page
    .getByRole("button", { name: "Save changes to active frequency" })
    .click();
  await expect(page.getByRole("status").getByText("Saved.")).toBeVisible();
  const edited = await request.get(`/api/v1/frequencies/${secondId}`);
  expect((await edited.json()).data.privateNote).toBe("A private memory");
  await page.getByRole("button", { name: "Delete frequency" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm" })
    .click();
  await expect(page.getByText("Frequency deleted.")).toBeVisible();
  expect((await request.get(`/api/v1/frequencies/${secondId}`)).status()).toBe(
    404,
  );
});
