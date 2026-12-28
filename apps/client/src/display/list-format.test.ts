import { expect, test } from 'vitest';
import { listFormat } from './list-format.ts';

test('joins names in the words of the locale, with one formatter per locale', () => {
  expect(listFormat('en-GB').format(['Mon', 'Wed', 'Fri'])).toBe('Mon, Wed and Fri');
  expect(listFormat('de').format(['Mo', 'Mi'])).toBe('Mo und Mi');
  expect(listFormat('de')).toBe(listFormat('de'));
});
