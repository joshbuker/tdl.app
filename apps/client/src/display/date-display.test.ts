import { describe, expect, test } from 'vitest';
import { dateTime } from './date-display.ts';

describe('dateTime', () => {
  test('a date and time, short, in the locale', () => {
    expect(dateTime('2026-12-23T10:05:00.000Z', 'en-US', 'UTC')).toBe('Dec 23, 2026, 10:05 AM');
  });

  test("in the device's time zone by default", () => {
    const iso = '2026-12-23T10:05:00.000Z';
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(dateTime(iso, 'en-US')).toBe(dateTime(iso, 'en-US', zone));
  });
});
