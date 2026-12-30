import { defineConfig } from '@playwright/test';
import base from './playwright.config.ts';

// Takes the README's pictures (`pnpm screenshots`), apart from the tests: they change with every
// run, as the dates in them are relative to today.
export default defineConfig({
  ...base,
  testMatch: 'readme-screenshots.ts',
  reporter: 'list',
  workers: 2,
  timeout: 60_000,
});
