import { describe, expect, test } from 'vitest';
import {
  calendarDay,
  calendarEvents,
  calendarLocale,
  customDuration,
  DURATION_CHOICES,
  pickerHasDuration,
  pickerValueOf,
  plainDateOfCalendar,
  quickChoices,
  storedDate,
  TIME_CHOICES,
  timeChoiceText,
  uses24Hour,
  withDate,
  withDuration,
  withTime,
} from './date-picker.ts';

const date = (text: string): Temporal.PlainDate => Temporal.PlainDate.from(text);
const time = (text: string): Temporal.PlainTime => Temporal.PlainTime.from(text);

describe('quickChoices', () => {
  // 2026-11-18 is a Wednesday.
  const wednesday = date('2026-11-18');
  const byId = (today: Temporal.PlainDate, weekStart: number): Record<string, string | null> =>
    Object.fromEntries(
      quickChoices(today, weekStart).map((c) => [c.id, c.date?.toString() ?? null]),
    );

  test('for a Wednesday with the week starting on Monday', () => {
    expect(byId(wednesday, 1)).toEqual({
      today: '2026-11-18',
      tomorrow: '2026-11-19',
      weekend: '2026-11-21',
      nextWeek: '2026-11-23',
      none: null,
    });
  });

  test('for a Wednesday with the week starting on Sunday', () => {
    expect(byId(wednesday, 7).nextWeek).toBe('2026-11-22');
  });

  test('the weekend is today on a Saturday, and next week is the following start day', () => {
    const saturday = date('2026-11-21');
    expect(byId(saturday, 1).weekend).toBe('2026-11-21');
    expect(byId(saturday, 1).nextWeek).toBe('2026-11-23');
  });

  test('next week is a full week away when today is the start day', () => {
    expect(byId(date('2026-11-16'), 1).nextWeek).toBe('2026-11-23');
  });

  test('the order is today, tomorrow, weekend, next week, none', () => {
    expect(quickChoices(wednesday, 1).map((c) => c.id)).toEqual([
      'today',
      'tomorrow',
      'weekend',
      'nextWeek',
      'none',
    ]);
  });
});

describe('pickerValueOf', () => {
  test('nothing stored is an empty picker', () => {
    expect(pickerValueOf(null, null, 'Asia/Tokyo')).toEqual({
      date: null,
      time: null,
      duration: null,
    });
  });

  test('a date has no time', () => {
    const v = pickerValueOf('2026-11-19', 'PT1H', 'Asia/Tokyo');
    expect(v.date?.toString()).toBe('2026-11-19');
    expect(v.time).toBeNull();
    expect(v.duration?.toString()).toBe('PT1H');
  });

  test('a date-time is shown in the account zone', () => {
    const v = pickerValueOf('2026-11-19T15:00+09:00[Asia/Tokyo]', null, 'Europe/London');
    expect(v.date?.toString()).toBe('2026-11-19');
    expect(v.time?.toString()).toBe('06:00:00');
  });

  test('an unreadable duration is none', () => {
    expect(pickerValueOf('2026-11-19', 'nonsense', 'UTC').duration).toBeNull();
  });
});

describe('storedDate', () => {
  const zone = 'Asia/Tokyo';
  const empty = { date: null, time: null, duration: null };

  test('nothing picked stores nothing', () => {
    expect(storedDate(empty, zone)).toEqual({ ok: true, value: null });
  });

  test('a date alone stores the date', () => {
    expect(storedDate({ ...empty, date: date('2026-11-19') }, zone)).toEqual({
      ok: true,
      value: '2026-11-19',
    });
  });

  test('a date-time picked in the account zone stores that zone', () => {
    const v = { ...empty, date: date('2026-11-19'), time: time('15:00') };
    expect(storedDate(v, zone)).toEqual({
      ok: true,
      value: '2026-11-19T15:00+09:00[Asia/Tokyo]',
    });
  });

  test('a time with no date is an error and stores nothing', () => {
    expect(storedDate({ ...empty, time: time('15:00') }, zone)).toEqual({
      ok: false,
      error: 'time-needs-date',
    });
  });

  test('what is stored reads back the same', () => {
    const v = { ...empty, date: date('2026-11-19'), time: time('15:00') };
    const stored = storedDate(v, zone);
    if (!stored.ok) throw new Error('expected a value');
    expect(pickerValueOf(stored.value, null, zone)).toEqual(v);
  });
});

describe('changing one part keeps the others', () => {
  const v = {
    date: date('2026-11-19'),
    time: time('15:00'),
    duration: Temporal.Duration.from({ hours: 1 }),
  };

  test('withDate keeps the time and duration', () => {
    const next = withDate(v, date('2026-11-20'));
    expect(next.date?.toString()).toBe('2026-11-20');
    expect(next.time?.toString()).toBe('15:00:00');
    expect(next.duration?.toString()).toBe('PT1H');
  });

  test('clearing the date clears the time', () => {
    const next = withDate(v, null);
    expect(next.date).toBeNull();
    expect(next.time).toBeNull();
  });

  test('withTime and withDuration change only their part', () => {
    expect(withTime(v, time('09:00')).date?.toString()).toBe('2026-11-19');
    expect(withTime(v, null).time).toBeNull();
    expect(withDuration(v, null).duration).toBeNull();
    expect(withDuration(v, null).time?.toString()).toBe('15:00:00');
  });
});

describe('customDuration', () => {
  test('keeps the unit entered', () => {
    expect(customDuration(90, 'minutes')?.toString()).toBe('PT90M');
    expect(customDuration(3, 'hours')?.toString()).toBe('PT3H');
    expect(customDuration(2, 'days')?.toString()).toBe('P2D');
  });

  test('is none outside the allowed range', () => {
    expect(customDuration(0, 'minutes')).toBeNull();
    expect(customDuration(400, 'days')).toBeNull();
    expect(customDuration(1.5, 'hours')).toBeNull();
    expect(customDuration(Number.NaN, 'hours')).toBeNull();
  });
});

describe('choices', () => {
  test('are the agreed ones', () => {
    expect(DURATION_CHOICES).toEqual(['PT15M', 'PT30M', 'PT1H', 'PT2H', 'P1D']);
    expect(TIME_CHOICES).toEqual(['09:00', '12:00', '17:00', '23:00']);
  });

  test('only the schedule picker carries a duration', () => {
    expect(pickerHasDuration('schedule')).toBe(true);
    expect(pickerHasDuration('deadline')).toBe(false);
    expect(pickerHasDuration('prioritize')).toBe(false);
  });
});

describe('calendarLocale', () => {
  test('names come from Intl, starting with Sunday and January', () => {
    const l = calendarLocale('en-US');
    expect(l.days[0]).toBe('Sunday');
    expect(l.days).toHaveLength(7);
    expect(l.daysShort[1]).toBe('Mon');
    expect(l.months[0]).toBe('January');
    expect(l.monthsShort[11]).toBe('Dec');
    expect(calendarLocale('de-DE').days[1]).toBe('Montag');
  });
});

describe('uses24Hour', () => {
  test('follows the setting, else the region', () => {
    expect(uses24Hour(true, 'en-GB')).toBe(false);
    expect(uses24Hour(false, 'en-US')).toBe(true);
    expect(uses24Hour(undefined, 'en-GB')).toBe(true);
    expect(uses24Hour(undefined, 'en-US')).toBe(false);
  });
});

describe('timeChoiceText', () => {
  test('is the time as the account shows times', () => {
    expect(timeChoiceText('17:00', 'en-US', true)).toBe('5:00 PM');
    expect(timeChoiceText('17:00', 'en-GB', false)).toBe('17:00');
  });
});

describe('calendarDay', () => {
  test('converts between a date and the calendar widget text', () => {
    expect(calendarDay(date('2026-11-19'))).toBe('2026-11-19');
    expect(calendarDay(null)).toBe('');
    expect(plainDateOfCalendar('2026-11-19')?.toString()).toBe('2026-11-19');
    expect(plainDateOfCalendar(null)).toBeNull();
  });

  test('marks other dates in the widget form (slashes)', () => {
    expect(calendarEvents([{ date: date('2026-11-19') }])).toEqual(['2026/11/19']);
  });
});
