import { describe, expect, test } from 'vitest';
import { openTarget, resolveSettings } from '../src/settings.ts';

const settings = (fields: [string, unknown][]) => resolveSettings(new Map(fields), new Map());
const available = (): boolean => true;

describe('Personalization', () => {
  test('Open on the last page used', () => {
    const s = settings([['start', { preset: 'upcoming', page: null }], ['preset.upcoming.page', 'calendar']]);
    expect(openTarget(s.start, s, available)).toEqual({ preset: 'upcoming', page: 'calendar' });
  });

  test('Open on a fixed page', () => {
    const s = settings([['start', { preset: 'upcoming', page: 'list' }], ['preset.upcoming.page', 'calendar']]);
    expect(openTarget(s.start, s, available)).toEqual({ preset: 'upcoming', page: 'list' });
  });

  test('Hidden page falls back to List', () => {
    const s = settings([
      ['tabs', [{ kind: 'preset', preset: 'upcoming', page: 'calendar' }]],
      ['pagesShown', ['list', 'tree', 'graph']],
    ]);
    const tab = s.tabs[0];
    if (tab?.kind !== 'preset') throw new Error('expected a preset tab');
    expect(openTarget(tab, s, available).page).toBe('list');
  });

  test('Tab with a fixed page', () => {
    const s = settings([
      ['tabs', [{ kind: 'preset', preset: 'upcoming', page: 'calendar' }]],
      ['preset.upcoming.page', 'list'],
    ]);
    const tab = s.tabs[0];
    if (tab?.kind !== 'preset') throw new Error('expected a preset tab');
    expect(openTarget(tab, s, available).page).toBe('calendar');
  });
});
