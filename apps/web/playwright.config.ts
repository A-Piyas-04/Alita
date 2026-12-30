import { defineConfig, devices } from "@playwright/test";
import { API, SECRET, TZ, WEB } from "./e2e/env";

const quiet = { stdout: "ignore", stderr: "pipe", reuseExistingServer: !process.env.CI } as const;

/** Runs against the local Supabase (`pnpm db:start`), with its own API and the demo brain. */
export default defineConfig({
  testDir: "./e2e",
  globalTeardown: "./e2e/clean.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 2,
  reporter: process.env.CI ? "github" : "line",
  use: {
    baseURL: WEB,
    actionTimeout: 15_000,
    timezoneId: TZ,
    locale: "en-US",
    // What leaves stays in the picture for a moment. motion.spec.ts looks at that, the rest doesn't wait.
    contextOptions: { reducedMotion: "reduce" },
    trace: "retain-on-failure",
    permissions: ["clipboard-read", "clipboard-write"],
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "phone",
      testMatch: /phone|a11y/,
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      ...quiet,
      command: "node ../../scripts/uv.mjs run uvicorn app.main:app --port 8100 --host 127.0.0.1",
      url: `${API}/health`,
      env: {
        ALITA_IGNORE_ENV_FILE: "1",
        LLM_MODE: "fake",
        WORKER_SECRET: SECRET,
        WEB_ORIGIN: WEB,
        API_URL: API,
        // The demo brain costs nothing, so a day full of test runs mustn't use up its share.
        LLM_DAILY_MAIN: "100000",
        LLM_DAILY_BACKUP: "100000",
        LLM_PER_MINUTE: "1000",
      },
    },
    {
      ...quiet,
      command: "pnpm exec next build && pnpm exec next start --port 3100",
      url: `${WEB}/sign-in`,
      timeout: 300_000,
      env: { NEXT_DIST_DIR: ".next-e2e", NEXT_PUBLIC_API_URL: API, NEXT_PUBLIC_SITE_URL: WEB },
    },
  ],
});
