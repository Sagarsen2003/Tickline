import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 40000,
  expect: { timeout: 10000 },
  use: {
    baseURL: process.env.TEST_URL || "http://127.0.0.1:3000",
    channel: process.env.CHROME_CHANNEL || undefined,
    viewport: { width: 1366, height: 900 },
    trace: "retain-on-failure",
  },
  webServer: process.env.TEST_URL
    ? undefined
    : {
        command: "npm run dev:mock",
        url: "http://127.0.0.1:3000/api/v1/health",
        reuseExistingServer: true,
        timeout: 120000,
      },
});
