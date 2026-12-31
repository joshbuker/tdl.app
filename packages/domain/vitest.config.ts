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
      // Typed dates, and titles that hold them, again on machines behind and ahead of UTC: chrono-node
      // reads its reference with the system's own `Date` getters, and that zone must never leak into
      // the result.
      ...[
        { name: 'domain-new-york', zone: 'America/New_York' },
        { name: 'domain-tokyo', zone: 'Asia/Tokyo' },
      ].map(({ name, zone }) => ({
        extends: true as const,
        test: {
          name,
          include: ['test/typed-dates.test.ts', 'test/title-details.test.ts'],
          env: { TZ: zone },
        },
      })),
    ],
  },
});
