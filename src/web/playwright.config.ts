import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { API_URL, CALLBACK_ORIGIN, GOOGLE_URL, WEB_URL } from './e2e/env';

// End-to-end suite: drives the real web app against the real backend and the
// local Postgres. Each test signs in as its own throwaway user via dev-login,
// so tests run in parallel without sharing state; global teardown deletes
// those users. See "E2E tests" in CLAUDE.md.
export default defineConfig({
  testDir: './e2e',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: true,
  workers: 4,
  expect: { timeout: 7_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    // Dates on screen are local: pin the zone so the agenda math is stable.
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Starts its own backend, on the suite's date, so stop yours on :3001 first.
  // A web app already running on :3000 is reused.
  webServer: [
    {
      command: 'npm run dev',
      cwd: '../backend',
      url: `${API_URL}/`,
      env: {
        DEV_AUTH_BYPASS: 'true',
        FAKE_GOOGLE_URL: GOOGLE_URL,
        TZ: 'Asia/Kolkata',
        NODE_OPTIONS: `--import=${pathToFileURL(path.resolve('e2e/clock.mjs'))}`,
      },
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev',
      url: WEB_URL,
      env: { NEXT_PUBLIC_DEV_AUTH: 'true', NEXT_PUBLIC_API_URL: API_URL },
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'node e2e/google-server.mjs',
      url: GOOGLE_URL,
      reuseExistingServer: true,
    },
    {
      // The fake AI assistant's OAuth redirect URI.
      command: 'node e2e/callback-server.mjs',
      url: CALLBACK_ORIGIN,
      reuseExistingServer: true,
    },
  ],
});
