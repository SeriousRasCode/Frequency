import { expect, test } from "@playwright/test";

for (const width of [320, 390, 768, 1440]) {
  test(`shell fits ${width}px without horizontal overflow`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /Different lives.*Same wavelength/i }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "አማርኛ" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "am");
    await expect(
      page.getByRole("heading", { name: /የተለያዩ ሕይወቶች/ }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

test("keyboard navigation, locale and theme persist", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "አማርኛ" }).click();
  await page.getByRole("button", { name: /ወደ ብርሃን/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "am");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page
    .getByRole("navigation", { name: "የሞባይል አሰሳ" })
    .getByRole("link", { name: "አስስ" })
    .click();
  await expect(page.getByRole("heading", { name: "አስስ" })).toBeVisible();
});

test("desktop sidebar scrolls in a short window", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 480 });
  await page.goto("/");
  const sidebar = page.locator(".sidebar");
  await expect(sidebar).toBeVisible();
  expect(
    await sidebar.evaluate((node) => getComputedStyle(node).overflowY),
  ).toBe("auto");
  expect(
    await sidebar.evaluate((node) => node.scrollHeight > node.clientHeight),
  ).toBe(true);
  await sidebar.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(
    sidebar.getByRole("link", { name: "Settings" }),
  ).toBeInViewport();
});

test("mobile navigation reaches secondary pages and header stays available", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/explore");
  const bar = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(bar).toBeInViewport();
  await bar.getByRole("link", { name: "More" }).click();
  await expect(page.getByRole("heading", { name: "More" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "More" })
    .getByRole("link", { name: /Collections/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Collections" }),
  ).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("link", { name: /You/ }).first()).toBeVisible();
  expect(
    await page
      .locator(".topbar")
      .evaluate((node) => getComputedStyle(node).position),
  ).toBe("sticky");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("wavelength and route links render without fabricated feed", async ({
  page,
}) => {
  await page.goto("/wavelength");
  await expect(page.getByRole("heading", { name: "Wavelength" })).toBeVisible();
  await expect(page.locator("[data-testid=frequency-card]")).toHaveCount(0);
  await page.goto("/explore");
  await page.getByRole("link", { name: /Pulse/ }).last().click();
  await expect(page.getByRole("heading", { name: "Pulse" })).toBeVisible();
});

test("private and token routes request no indexing or referrer", async ({
  page,
}) => {
  await page.goto("/letter/sample-token");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex,nofollow",
  );
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute(
    "content",
    "no-referrer",
  );
});

test("font assets load from the app origin", async ({ page }) => {
  const externalFonts: string[] = [];
  page.on("request", (request) => {
    if (/fonts\.googleapis|fonts\.gstatic/.test(request.url()))
      externalFonts.push(request.url());
  });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  expect(externalFonts).toEqual([]);
});
