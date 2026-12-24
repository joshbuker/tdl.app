import { describe, expect, test } from 'vitest';
import { dateTime } from './date-display.ts';

describe('dateTime', () => {
  test('a date and time, short, in the locale', () => {
    expect(dateTime('2026-12-23T10:05:00.000Z', 'en-US', 'UTC', undefined)).toBe(
      'Dec 23, 2026, 10:05 AM',
    );
  });

  test('in the given time zone', () => {
    expect(dateTime('2026-12-23T10:05:00.000Z', 'en-US', 'Asia/Tokyo', undefined)).toBe(
      'Dec 23, 2026, 7:05 PM',
    );
  });

  test('12 or 24 hours when chosen, else the region decides', () => {
    const iso = '2026-12-23T15:05:00.000Z';
    expect(dateTime(iso, 'en-US', 'UTC', false)).toBe('Dec 23, 2026, 15:05');
    expect(dateTime(iso, 'en-GB', 'UTC', true)).toMatch(/3:05\s?pm$/i);
    expect(dateTime(iso, 'en-GB', 'UTC', undefined)).toBe('23 Dec 2026, 15:05');
  });
});
