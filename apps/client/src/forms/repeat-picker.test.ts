import { parseDateValue, type DateValue, type Recurrence } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import type { DateTextOptions, Text } from '../display/date-text.ts';
import {
  customRepeatOf,
  customSummary,
  repeatFrom,
  repeatMenu,
  monthNames,
  ruleOf,
  sameRule,
  weekdayToggles,
  type CustomRepeat,
} from './repeat-picker.ts';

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

const value = (text: string): DateValue => {
  const parsed = parseDateValue(text);
  if (parsed === null) throw new Error(`not a date: ${text}`);
  return parsed;
};

// Thursday 24 December 2026, 12:00 in Paris.
const ctx = { now: Temporal.Instant.from('2026-12-24T11:00:00Z'), timeZone: 'Europe/Paris' };
const o: DateTextOptions = {
  locale: 'en-US',
  timeZone: 'Europe/Paris',
  hour12: false,
  today: Temporal.PlainDate.from('2026-12-24'),
};
// Saturday 26 December 2026.
const saturday = value('2026-12-26');

describe('customRepeatOf and ruleOf', () => {
  const base = customRepeatOf(null, saturday);

  test('with no rule, the form starts from the date: weekly on its weekday, its day, its date', () => {
    expect(base).toEqual({
      mode: 'schedule',
      every: 1,
      unit: 'week',
      weekdays: ['sat'],
      monthly: 'day',
      monthDay: 26,
      nth: 4,
      nthWeekday: 'sat',
      yearMonth: 12,
      yearDay: 26,
      time: null,
    } satisfies CustomRepeat);
    // A timed schedule keeps its time.
    expect(customRepeatOf(null, value('2026-12-28T09:00+01:00[Europe/Paris]')).time).toBe('09:00');
  });

  test.each<[string, Partial<CustomRepeat>]>([
    ['every 3 days', { unit: 'day', every: 3 }],
    [
      'every 2 weeks on Mon and Thu at 9:00',
      { unit: 'week', every: 2, weekdays: ['mon', 'thu'], time: '09:00' },
    ],
    ['every month on the 31st', { unit: 'month', monthly: 'day', monthDay: 31 }],
    ['every month on the last day', { unit: 'month', monthly: 'last' }],
    [
      'every 2 months on the 2nd Tuesday',
      { unit: 'month', every: 2, monthly: 'nth', nth: 2, nthWeekday: 'tue' },
    ],
    [
      'every month on the last Friday',
      { unit: 'month', monthly: 'nth', nth: -1, nthWeekday: 'fri' },
    ],
    ['every year on 29 Feb', { unit: 'year', yearMonth: 2, yearDay: 29 }],
    [
      '4 weeks after completion at 10:00',
      { mode: 'afterCompletion', unit: 'week', every: 4, time: '10:00' },
    ],
    ['a day after completion', { mode: 'afterCompletion', unit: 'day' }],
  ])('%s round-trips', (_, change) => {
    const c: CustomRepeat = { ...base, ...change };
    const rule = ruleOf(c, saturday);
    expect(rule).not.toBeNull();
    expect(customRepeatOf(rule, saturday)).toEqual(c);
  });

  test('a fixed rule is anchored on the date it starts from', () => {
    expect(ruleOf({ ...base, every: 2 }, saturday)).toEqual({
      kind: 'fixed',
      unit: 'week',
      every: 2,
      weekdays: ['sat'],
      anchor: '2026-12-26',
    } satisfies Recurrence);
  });

  test('weekdays come in week order, whatever order they were chosen in', () => {
    expect(ruleOf({ ...base, weekdays: ['thu', 'mon'] }, saturday)).toMatchObject({
      weekdays: ['mon', 'thu'],
    });
  });

  test.each<[string, Partial<CustomRepeat>]>([
    ['no weekdays', { unit: 'week', weekdays: [] }],
    ['every 0', { every: 0 }],
    ['every 1000', { every: 1000 }],
    ['every 1.5', { every: 1.5 }],
    ['day 32', { unit: 'month', monthDay: 32 }],
    ['30 February', { unit: 'year', yearMonth: 2, yearDay: 30 }],
    ['a time that is not one', { time: '9 o clock' }],
  ])('%s is incomplete: no rule', (_, change) => {
    expect(ruleOf({ ...base, ...change }, saturday)).toBeNull();
  });

  test('a fifth weekday of the month starts as the last one', () => {
    // Thursday 31 December 2026 is the fifth Thursday.
    expect(customRepeatOf(null, value('2026-12-31'))).toMatchObject({ nth: -1, nthWeekday: 'thu' });
  });
});

describe('customSummary', () => {
  test('every 2 weeks on Mon and Thu at 09:00 from Mon 28 Dec: next after completing is Thu 31', () => {
    const monday = '2026-12-28T09:00+01:00[Europe/Paris]';
    const c: CustomRepeat = {
      ...customRepeatOf(null, value(monday)),
      every: 2,
      weekdays: ['mon', 'thu'],
    };
    const summary = customSummary(c, { schedule: monday }, ctx, o);
    expect(render(summary.rule)).toBe('Every 2 weeks on Mon and Thu at 09:00');
    expect(summary.next).toMatch(/^2026-12-31T09:00/);
  });

  test('after completion counts from today, keeping the time', () => {
    const c: CustomRepeat = {
      ...customRepeatOf(null, value('2026-12-24T10:00+01:00[Europe/Paris]')),
      mode: 'afterCompletion',
      every: 4,
    };
    const summary = customSummary(c, { schedule: '2026-12-24T10:00+01:00[Europe/Paris]' }, ctx, o);
    expect(render(summary.rule)).toBe('4 weeks after completion at 10:00');
    expect(summary.next).toMatch(/^2027-01-21T10:00/);
  });

  test('an incomplete form has no rule and no next date', () => {
    const c: CustomRepeat = { ...customRepeatOf(null, saturday), weekdays: [] };
    expect(customSummary(c, { schedule: null }, ctx, o)).toEqual({ rule: null, next: null });
  });
});

describe('repeatFrom', () => {
  test("the schedule's date and time, else today", () => {
    expect(repeatFrom('2026-12-26', ctx)).toEqual(saturday);
    expect(repeatFrom(null, ctx)).toEqual(value('2026-12-24'));
  });
});

describe('repeatMenu', () => {
  test("the quick repeats are worded from the schedule's date", () => {
    const menu = repeatMenu(saturday, null, o);
    expect(menu.map((choice) => `${render(choice.label)} ${render(choice.detail)}`.trim())).toEqual(
      [
        'Every day',
        'Every weekday Mon–Fri',
        'Every week on Saturday',
        'Every month on the 26th',
        'Every year on Dec 26',
      ],
    );
    expect(menu.map((choice) => choice.on)).toEqual([false, false, false, false, false]);
  });

  test("the current rule's choice is on, whatever its anchor", () => {
    const weekly: Recurrence = {
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['sat'],
      anchor: '2026-01-03',
    };
    expect(repeatMenu(saturday, weekly, o).map((choice) => choice.on)).toEqual([
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  test("a timed schedule's quick repeats keep its time", () => {
    const menu = repeatMenu(value('2026-12-26T09:00+01:00[Europe/Paris]'), null, o);
    expect(menu[2]?.rule).toMatchObject({ unit: 'week', weekdays: ['sat'], time: '09:00' });
  });
});

describe('weekdayToggles and monthNames', () => {
  test('weekdays in the order the week starts, short and full names', () => {
    expect(weekdayToggles('en-US', 7).map((d) => d.day)).toEqual([
      'sun',
      'mon',
      'tue',
      'wed',
      'thu',
      'fri',
      'sat',
    ]);
    expect(weekdayToggles('en-US', 1)[0]).toEqual({ day: 'mon', label: 'M', name: 'Monday' });
  });

  test('months by number', () => {
    expect(monthNames('en-US')[11]).toEqual({ value: 12, label: 'December' });
  });
});

describe('sameRule', () => {
  const anchor = '2026-12-26';
  test('ignores the anchor and the order of weekdays and keys, and nothing else', () => {
    const monThu: Recurrence = {
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['mon', 'thu'],
      anchor,
    };
    expect(
      sameRule(monThu, {
        anchor: '2020-01-01',
        weekdays: ['thu', 'mon'],
        every: 1,
        unit: 'week',
        kind: 'fixed',
      }),
    ).toBe(true);
    expect(sameRule(monThu, { ...monThu, time: '09:00' })).toBe(false);
    expect(sameRule(monThu, { ...monThu, every: 2 })).toBe(false);
    expect(sameRule(monThu, { ...monThu, weekdays: ['mon'] })).toBe(false);
    const day26: Recurrence = { kind: 'fixed', unit: 'month', every: 1, on: { day: 26 }, anchor };
    expect(sameRule(day26, { ...day26, on: { day: 26 } })).toBe(true);
    expect(sameRule(day26, { ...day26, on: { last: true } })).toBe(false);
    expect(sameRule(day26, { kind: 'afterCompletion', unit: 'month', every: 1 })).toBe(false);
    const year: Recurrence = { kind: 'fixed', unit: 'year', every: 1, month: 12, day: 26, anchor };
    expect(sameRule(year, { ...year, day: 25 })).toBe(false);
  });
});
