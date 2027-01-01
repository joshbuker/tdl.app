import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

// Acceptance tests are the `*.acceptance.test.ts` files; check:scenarios reads their results
// from the JSON report. `pnpm test:e2e` builds the app first if it changed.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.test.ts',
  // A unit test, which Vitest runs.
  testIgnore: 'changes.test.ts',
  globalSetup: './e2e/global-setup.ts',
  // Four workers: each runs a headless Chromium against the one server, and the default (half the
  // cores, 7 here) oversubscribed this machine: 10 s per test and renderer crashes, for the same
  // 4.4 min as four workers (6 s per test), which fit the 30 s test timeout. Two take 6.1 min.
  // The tests of one file are shared out over the workers too, so a large file doesn't hold up
  // the end. If tests then run out of time, take workers away before raising the timeout.
  workers: 4,
  fullyParallel: true,
  // GitHub's machine takes two to three times as long as this one: on 2026-12-28 seven tests that
  // passed there took 27 to 30 s, and one that needed a little more failed.
  timeout: process.env.CI === undefined ? 30_000 : 60_000,
  // The whole run's limit, so that a suite that has grown too slow is noticed. 15 minutes is
  // temporary: it becomes 10 (30 in CI) when the other browser test files have moved to component
  // tests (docs/superpowers/specs/2027-01-01-faster-tests-design.md, "Afterwards").
  globalTimeout: (process.env.CI === undefined ? 15 : 45) * 60_000,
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
