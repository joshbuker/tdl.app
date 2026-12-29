import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

// Acceptance tests are the `*.acceptance.test.ts` files; check:scenarios reads their results
// from the JSON report. `pnpm test:e2e` builds the app first if it changed.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.test.ts',
  globalSetup: './e2e/global-setup.ts',
  // Four workers: each runs a headless Chromium against the one server, and the default (half the
  // cores, 7 here) oversubscribed this machine: 10 s per test and renderer crashes, for the same
  // 4.4 min as four workers (6 s per test), which fit the 30 s test timeout. Two take 6.1 min.
  workers: 4,
  // GitHub's machine takes two to three times as long as this one: on 2026-12-28 seven tests that
  // passed there took 27 to 30 s, and one that needed a little more failed.
  timeout: process.env.CI === undefined ? 30_000 : 60_000,
  forbidOnly: process.env.CI !== undefined,
  reporter: [
    ['list'],
    [
      'json',
      { outputFile: fileURLToPath(new URL('../../reports/playwright.json', import.meta.url)) },
    ],
  ],
  use: { trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
