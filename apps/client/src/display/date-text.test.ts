import { parseDateValue, parseDuration } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import {
  durationText,
  fullDateText,
  hour12Of,
  relativeDay,
  scheduleText,
  type DateTextOptions,
  type Text,
} from './date-text.ts';

// 2026-11-16 is a Monday.
const today = Temporal.PlainDate.from('2026-11-16');
const gb: DateTextOptions = { locale: 'en-GB', timeZone: 'Europe/London', hour12: false, today };
const us: DateTextOptions = { locale: 'en-US', timeZone: 'America/New_York', hour12: true, today };

/** Resolves a key from en-US.json the way vue-i18n would. */
function render(text: Text | null): string {
  if (text === null) return '';
  if ('text' in text) return text.text;
  let message: unknown = enUS;
  for (const part of text.key.split('.')) message = (message as Record<string, unknown>)[part];
  return (message as string).replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = text.params?.[name];
    return typeof value === 'object' ? render(value) : (value ?? '');
  });
}

const day = (iso: string): Temporal.PlainDate => Temporal.PlainDate.from(iso);

describe('relativeDay', () => {
  test('today, tomorrow and yesterday are keys', () => {
    expect(relativeDay(day('2026-11-16'), gb)).toEqual({ key: 'dates.today' });
    expect(relativeDay(day('2026-11-17'), gb)).toEqual({ key: 'dates.tomorrow' });
    expect(relativeDay(day('2026-11-15'), gb)).toEqual({ key: 'dates.yesterday' });
  });

  test('the weekday within the next 6 days', () => {
    expect(relativeDay(day('2026-11-19'), gb)).toEqual({ text: 'Thursday' });
    expect(relativeDay(day('2026-11-22'), gb)).toEqual({ text: 'Sunday' });
  });

  test('further away, a short date in the locale, with the year only when not this year', () => {
    expect(relativeDay(day('2026-12-03'), gb)).toEqual({ text: 'Thu 3 Dec' });
    expect(relativeDay(day('2026-12-03'), us)).toEqual({ text: 'Thu, Dec 3' });
    expect(relativeDay(day('2027-01-07'), gb)).toEqual({ text: 'Thu, 7 Jan 2027' });
  });

  test('a past day is a date, not a weekday', () => {
    expect(relativeDay(day('2026-11-12'), gb)).toEqual({ text: 'Thu 12 Nov' });
  });
});

describe('scheduleText', () => {
  const at = (s: string) => parseDateValue(s);

  test('nothing scheduled shows nothing', () => {
    expect(scheduleText(null, null, gb)).toBeNull();
  });

  test('a date alone is the relative day', () => {
    expect(render(scheduleText(at('2026-11-17'), null, gb))).toBe('Tomorrow');
  });

  test('a time follows the day, 24 hour', () => {
    const value = at('2026-11-19T15:00+00:00[Europe/London]');
    expect(render(scheduleText(value, null, gb))).toBe('Thursday 15:00');
    expect(render(scheduleText(value, parseDuration('PT1H'), gb))).toBe('Thursday 15:00 to 16:00');
  });

  test('12 hour shows AM and PM', () => {
    const value = at('2026-11-19T15:00-05:00[America/New_York]');
    expect(render(scheduleText(value, parseDuration('PT1H'), us))).toBe(
      'Thursday 3:00 PM to 4:00 PM',
    );
  });

  test('the time is read in the viewer zone, and so is the day', () => {
    const value = at('2026-11-19T15:00+09:00[Asia/Tokyo]');
    expect(render(scheduleText(value, null, us))).toBe('Thursday 1:00 AM');
    const late = at('2026-11-19T02:00+09:00[Asia/Tokyo]');
    expect(render(scheduleText(late, null, us))).toBe('Wednesday 12:00 PM');
  });

  test('today, tomorrow and yesterday keep a time', () => {
    expect(render(scheduleText(at('2026-11-16T09:30+00:00[Europe/London]'), null, gb))).toBe(
      'Today 09:30',
    );
    expect(
      render(scheduleText(at('2026-11-17T09:30+00:00[Europe/London]'), parseDuration('PT15M'), gb)),
    ).toBe('Tomorrow 09:30 to 09:45');
  });

  test('a range ending on another day names that day too', () => {
    // 15:00 for a day, and 23:00 for two hours (London in November is UTC).
    expect(
      render(scheduleText(at('2026-11-16T15:00+00:00[Europe/London]'), parseDuration('P1D'), gb)),
    ).toBe('Today 15:00 to Tomorrow 15:00');
    expect(
      render(scheduleText(at('2026-11-16T23:00+00:00[Europe/London]'), parseDuration('PT2H'), gb)),
    ).toBe('Today 23:00 to Tomorrow 01:00');
    expect(
      render(scheduleText(at('2026-11-19T23:30+00:00[Europe/London]'), parseDuration('PT1H'), gb)),
    ).toBe('Thursday 23:30 to Friday 00:30');
  });

  test('a range on one day names the day once', () => {
    expect(
      render(scheduleText(at('2026-11-16T09:00+00:00[Europe/London]'), parseDuration('PT3H'), gb)),
    ).toBe('Today 09:00 to 12:00');
  });

  test('across a daylight-saving change the end is the next day in the viewer zone', () => {
    // US clocks went back on 2026-11-01; here the day is Sunday 2026-11-01 in New York, 25 hours long.
    const nov1: DateTextOptions = { ...us, today: Temporal.PlainDate.from('2026-11-01') };
    const start = at('2026-11-01T23:00-05:00[America/New_York]');
    expect(render(scheduleText(start, parseDuration('PT2H'), nov1))).toBe(
      'Today 11:00 PM to Tomorrow 1:00 AM',
    );
    // 00:30 EDT plus 24 hours of elapsed time lands at 23:30 EST the same day: no extra day.
    const early = at('2026-11-01T00:30-04:00[America/New_York]');
    expect(render(scheduleText(early, parseDuration('PT24H'), nov1))).toBe(
      'Today 12:30 AM to 11:30 PM',
    );
  });

  test('a day-long duration on a date is ignored', () => {
    expect(render(scheduleText(at('2026-11-17'), parseDuration('P2D'), gb))).toBe('Tomorrow');
  });
});

describe('every key the text names exists', () => {
  test('yesterday and the rest', () => {
    const value = parseDateValue('2026-11-15T09:00+00:00[Europe/London]');
    expect(render(scheduleText(value, null, gb))).toBe('Yesterday 09:00');
    expect(render(scheduleText(value, parseDuration('PT1H'), gb))).toBe('Yesterday 09:00 to 10:00');
    expect(render(relativeDay(day('2026-11-15'), gb))).toBe('Yesterday');
  });
});

describe('durationText', () => {
  test('days, hours and minutes', () => {
    expect(render(durationText(parseDuration('P2D')!))).toBe('2 days');
    expect(render(durationText(parseDuration('P1D')!))).toBe('1 day');
    expect(render(durationText(parseDuration('PT2H')!))).toBe('2 hours');
    expect(render(durationText(parseDuration('PT1H')!))).toBe('1 hour');
    expect(render(durationText(parseDuration('PT15M')!))).toBe('15 min');
  });
});

describe('fullDateText', () => {
  test('a date', () => {
    expect(fullDateText(parseDateValue('2026-11-19')!, gb)).toBe('Thursday, 19 November 2026');
  });

  test('a date-time in the viewer zone', () => {
    expect(fullDateText(parseDateValue('2026-11-19T15:00+09:00[Asia/Tokyo]')!, gb)).toBe(
      'Thursday, 19 November 2026, 06:00',
    );
  });
});

describe('hour12Of', () => {
  test('the region decides unless the user chose', () => {
    expect(hour12Of('region')).toBeUndefined();
    expect(hour12Of('12h')).toBe(true);
    expect(hour12Of('24h')).toBe(false);
  });
});
