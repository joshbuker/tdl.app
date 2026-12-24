import { describe, expect, test } from 'vitest';
import { regionWeekStart, tableWeekStart, weekStartOf } from './week-start.ts';

describe('regionWeekStart', () => {
  test('the region decides', () => {
    expect(regionWeekStart('en-US')).toBe(7);
    expect(regionWeekStart('en-GB')).toBe(1);
  });

  test('a locale Intl knows nothing about falls back to the table', () => {
    expect(tableWeekStart('xx-US')).toBe(7);
    expect(tableWeekStart('xx-DE')).toBe(1);
    expect(tableWeekStart('xx')).toBe(1);
    expect(regionWeekStart('not a locale')).toBe(1);
  });
});

describe('weekStartOf', () => {
  test('the setting wins; the region fills in', () => {
    expect(weekStartOf(1, 'en-US')).toBe(1);
    expect(weekStartOf(6, 'en-GB')).toBe(6);
    expect(weekStartOf('region', 'en-US')).toBe(7);
  });
});
