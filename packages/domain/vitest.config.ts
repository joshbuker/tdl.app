import { configDefaults, defineConfig } from 'vitest/config';

// The same tests run twice: on the runtime's own `Temporal`, and with the polyfill forced, so the
// two can't silently disagree (docs/design-decisions/temporal-with-polyfill.md).
export default defineConfig({
  test: {
    projects: [
      { extends: true, test: { name: 'domain' } },
      {
        extends: true,
        test: {
          name: 'domain-polyfill',
          setupFiles: ['test/setup/force-polyfill.ts'],
          // Each scenario reports once.
          exclude: [...configDefaults.exclude, 'test/**/*.acceptance.test.ts'],
        },
      },
    ],
  },
});
