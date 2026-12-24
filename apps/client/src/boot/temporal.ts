import { defineBoot } from '#q-app';

// Old WebViews and browsers have no Temporal (docs/design-decisions/temporal-with-polyfill.md).
// Boot steps run in order, so this finishes before `app` starts the app core.
export default defineBoot(async () => {
  if (!('Temporal' in globalThis)) await import('temporal-polyfill/global');
});
