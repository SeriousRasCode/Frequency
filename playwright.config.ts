import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  use: {
    baseURL: "http://127.0.0.1:8787",
    channel: process.env.CI ? undefined : "msedge",
  },
  webServer: {
    command:
      "node ./node_modules/wrangler/bin/wrangler.js dev --local --port 8787",
    url: "http://127.0.0.1:8787/api/v1/health",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
