import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// The desktop app's tests: each launches the built app (dist/electron/UnPackaged) in Electron.
// `pnpm test:electron` builds it first, for the server global-setup.ts starts on ELECTRON_E2E_PORT.
// check:scenarios reads the acceptance results from the JSON report.
export default defineConfig({
  testDir: '.',
  testMatch: '*.test.ts',
  globalSetup: './global-setup.ts',
  forbidOnly: process.env.CI !== undefined,
  // One test at a time: every test launches the same built app (dist/electron/UnPackaged), built
  // for the one server on the fixed ELECTRON_E2E_PORT.
  workers: 1,
  outputDir: fileURLToPath(new URL('../test-results/electron', import.meta.url)),
  reporter: [
    ['list'],
    [
      'json',
      {
        outputFile: fileURLToPath(
          new URL('../../../reports/playwright-electron.json', import.meta.url),
        ),
      },
    ],
  ],
  use: { trace: 'retain-on-failure' },
});
