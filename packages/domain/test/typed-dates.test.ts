import { describe, expect, test } from 'vitest';
import { parseDateInput, parseLength, type DateInputField, type ParsedDateInput, type Recurrence, type Weekday } from '../src/index.ts';

// Also run under TZ=America/New_York (the `domain-new-york` project): the machine's zone must not leak in.

const ZONE = 'Europe/Paris';

/** Typed text at a wall-clock moment in Paris; Thursday 2026-12-24 15:00 unless given. */
const parse = (
  text: string,
  options: { field?: DateInputField; schedule?: string | null; local?: string; weekStart?: number } = {},
): ParsedDateInput =>
  parseDateInput(text, options.field ?? 'schedule', {
    now: Temporal.ZonedDateTime.from(`${options.local ?? '2026-12-24T15:00'}[${ZONE}]`).toInstant(),
    timeZone: ZONE,
    weekStart: options.weekStart ?? 1,
    schedule: options.schedule ?? null,
  });

const date = (value: string, duration: string | null = null): ParsedDateInput => ({ kind: 'date', value, duration });
const repeats = (rule: Recurrence, schedule: string): ParsedDateInput => ({ kind: 'recurrence', rule, schedule });
const paris = (local: string) => `${local}+01:00[Europe/Paris]`;

describe('parseDateInput, one-off dates', () => {
  test.each([
    ['monday', date('2026-12-28')], // the coming Monday, though last Monday is closer
    ['dec 1', date('2027-12-01')],
    ['monday 3pm', date(paris('2026-12-28T15:00'))],
    ['tomorrow', date('2026-12-25')],
    ['in 2 weeks', date('2027-01-07')],
    ['25 dec', date('2026-12-25')],
    ['dec 25', date('2026-12-25')],
    ['next friday', date('2027-01-01')],
    ['Monday', date('2026-12-28')],
    ['  tomorrow  ', date('2026-12-25')],
    ['tomorrow at 9am', date(paris('2026-12-25T09:00'))],
    ['in 2 hours', date(paris('2026-12-24T17:00'))],
    ['in 30 minutes', date(paris('2026-12-24T15:30'))],
    ['in 3 days', date('2026-12-27')],
    ['next week', date('2026-12-28')],
    ['in 2h', date(paris('2026-12-24T17:00'))],
    ['2 hours from now', date(paris('2026-12-24T17:00'))],
    ['2 hours later', date(paris('2026-12-24T17:00'))],
    ['in 1.5 hours', date(paris('2026-12-24T16:30'))],
    ['half an hour from now', date(paris('2026-12-24T15:30'))],
    ['in half an hour', date(paris('2026-12-24T15:30'))],
    ['an hour from now', date(paris('2026-12-24T16:00'))],
    ['30 mins later', date(paris('2026-12-24T15:30'))],
    ['2 weeks from now', date('2027-01-07')],
    ['3 days later', date('2026-12-27')],
    ['in 1 month', date('2027-01-24')],
    ['monday 3pm for 2 hours', date(paris('2026-12-28T15:00'), 'PT2H')],
    ['monday 3pm to 4:30pm', date(paris('2026-12-28T15:00'), 'PT90M')],
  ])('%s', (text, expected) => {
    expect(parse(text)).toEqual(expected);
  });

  // 01:30 on the spring-forward night in Paris: 02:00 to 03:00 doesn't exist, so two hours on is 04:30.
  test.each(['in 2 hours', '2 hours from now', 'in 2h'])('%s across the clock change is two real hours', (text) => {
    expect(parse(text, { local: '2027-03-28T01:30' })).toEqual(date('2027-03-28T04:30+02:00[Europe/Paris]'));
  });

  test.each(['in 2 hours and 30 minutes', 'in 1.5 days', 'next friday at blah', 'next week blah'])(
    '%j is ours or nothing: never handed to chrono',
    (text) => {
      expect(parse(text)).toEqual({ kind: 'none' });
    },
  );

  test('next week starts on the week start setting', () => {
    expect(parse('next week', { weekStart: 7 })).toEqual(date('2026-12-27'));
  });

  test('a one-off is fine in the deadline and prioritize fields', () => {
    expect(parse('monday', { field: 'deadline' })).toEqual(date('2026-12-28'));
    expect(parse('monday 3pm', { field: 'prioritize' })).toEqual(date(paris('2026-12-28T15:00')));
  });
});

describe('parseDateInput, recurrences', () => {
  test.each<[string, string | null, ParsedDateInput]>([
    [
      'every monday',
      null,
      repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2026-12-28' }, '2026-12-28'),
    ],
    [
      'every saturday',
      '2027-01-02', // kept: it's an occurrence
      repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['sat'], anchor: '2027-01-02' }, '2027-01-02'),
    ],
    [
      'every monday at 9am',
      null,
      repeats(
        { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], time: '09:00', anchor: '2026-12-28' },
        paris('2026-12-28T09:00'),
      ),
    ],
    [
      'every day at 9',
      null,
      repeats({ kind: 'fixed', unit: 'day', every: 1, time: '09:00', anchor: '2026-12-25' }, paris('2026-12-25T09:00')),
    ],
    [
      'every weekday',
      null,
      repeats(
        { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], anchor: '2026-12-24' },
        '2026-12-24',
      ),
    ],
    [
      'every other week',
      null,
      repeats({ kind: 'fixed', unit: 'week', every: 2, weekdays: ['thu'], anchor: '2026-12-24' }, '2026-12-24'),
    ],
    [
      'every 3rd friday',
      null,
      repeats({ kind: 'fixed', unit: 'month', every: 1, on: { nth: 3, weekday: 'fri' }, anchor: '2027-01-15' }, '2027-01-15'),
    ],
    [
      'every last day',
      null,
      repeats({ kind: 'fixed', unit: 'month', every: 1, on: { last: true }, anchor: '2026-12-31' }, '2026-12-31'),
    ],
    [
      'every 31st',
      null,
      repeats({ kind: 'fixed', unit: 'month', every: 1, on: { day: 31 }, anchor: '2026-12-31' }, '2026-12-31'),
    ],
    [
      'every year on 26 dec',
      null,
      repeats({ kind: 'fixed', unit: 'year', every: 1, month: 12, day: 26, anchor: '2026-12-26' }, '2026-12-26'),
    ],
    ['every! 2 weeks', null, repeats({ kind: 'afterCompletion', unit: 'week', every: 2 }, '2026-12-24')],
    ['2 weeks after I finish it', null, repeats({ kind: 'afterCompletion', unit: 'week', every: 2 }, '2026-12-24')],
    ['every 2 weeks after completion', null, repeats({ kind: 'afterCompletion', unit: 'week', every: 2 }, '2026-12-24')],
    [
      '4 weeks after I finish it at 10am',
      null,
      repeats({ kind: 'afterCompletion', unit: 'week', every: 4, time: '10:00' }, paris('2026-12-24T10:00')),
    ],
    [
      'every! day at 10',
      null,
      repeats({ kind: 'afterCompletion', unit: 'day', every: 1, time: '10:00' }, paris('2026-12-24T10:00')),
    ],
    [
      'every other monday',
      null,
      repeats({ kind: 'fixed', unit: 'week', every: 2, weekdays: ['mon'], anchor: '2026-12-28' }, '2026-12-28'),
    ],
    [
      'every mon and thu',
      null,
      repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon', 'thu'], anchor: '2026-12-24' }, '2026-12-24'),
    ],
    [
      'every 2 weeks on monday, friday',
      null,
      repeats({ kind: 'fixed', unit: 'week', every: 2, weekdays: ['mon', 'fri'], anchor: '2026-12-25' }, '2026-12-25'),
    ],
    [
      'every 2nd tuesday',
      null,
      repeats({ kind: 'fixed', unit: 'month', every: 1, on: { nth: 2, weekday: 'tue' }, anchor: '2027-01-12' }, '2027-01-12'),
    ],
    [
      'every last friday',
      null,
      repeats({ kind: 'fixed', unit: 'month', every: 1, on: { nth: -1, weekday: 'fri' }, anchor: '2026-12-25' }, '2026-12-25'),
    ],
    [
      'every 3 months',
      null,
      repeats({ kind: 'fixed', unit: 'month', every: 3, on: { day: 24 }, anchor: '2026-12-24' }, '2026-12-24'),
    ],
    [
      'every month on the 15th',
      null,
      repeats({ kind: 'fixed', unit: 'month', every: 1, on: { day: 15 }, anchor: '2027-01-15' }, '2027-01-15'),
    ],
    [
      'every dec 26',
      null,
      repeats({ kind: 'fixed', unit: 'year', every: 1, month: 12, day: 26, anchor: '2026-12-26' }, '2026-12-26'),
    ],
    [
      'every monday starting jan 11',
      null,
      repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2027-01-11' }, '2027-01-11'),
    ],
    [
      // A start date already passed this year means next year's (chrono's forwardDate), like any typed date.
      'every day starting dec 20',
      null,
      repeats({ kind: 'fixed', unit: 'day', every: 1, anchor: '2027-12-20' }, '2027-12-20'),
    ],
    [
      'Every Monday at 9am',
      null,
      repeats(
        { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], time: '09:00', anchor: '2026-12-28' },
        paris('2026-12-28T09:00'),
      ),
    ],
  ])('%s (schedule %s)', (text, schedule, expected) => {
    expect(parse(text, { schedule })).toEqual(expected);
  });

  test.each<DateInputField>(['deadline', 'prioritize'])('every monday in %s is rejected', (field) => {
    expect(parse('every monday', { field })).toEqual({ kind: 'rejected', code: 'recurrence-not-allowed' });
  });
});

describe('parseDateInput, text that only looks like a date', () => {
  test.each(['may', 'march on', 'sat down', '2', 'every', 'every blah', '', '   ', 'every monday blah', 'tomorrow maybe', 'call mom'])(
    '%j is not understood',
    (text) => {
      expect(parse(text)).toEqual({ kind: 'none' });
    },
  );

  // Words that are an object's own properties elsewhere (`Object.prototype`) are not weekdays or months.
  test.each(['next constructor', 'every constructor', 'every tostring', 'every first constructor', 'every year on 2 constructor', 'every __proto__'])(
    '%j is not understood',
    (text) => {
      expect(parse(text)).toEqual({ kind: 'none' });
    },
  );

  test('nonsense in the deadline is not understood rather than rejected', () => {
    expect(parse('every blah', { field: 'deadline' })).toEqual({ kind: 'none' });
  });
});

describe("parseDateInput, the machine's zone", () => {
  // 01:00 on the 25th in Paris is still the 24th in New York (and in UTC it is midnight).
  const late = '2026-12-25T01:00';

  test('tomorrow is counted from the account zone', () => {
    expect(parse('tomorrow', { local: late })).toEqual(date('2026-12-26'));
  });

  test('in 2 hours is counted from now', () => {
    expect(parse('in 2 hours', { local: late })).toEqual(date(paris('2026-12-25T03:00')));
  });

  test('a weekday is counted from the account zone', () => {
    expect(parse('saturday', { local: late })).toEqual(date('2026-12-26'));
  });

  test('a timed recurrence is placed in the account zone', () => {
    expect(parse('every day at 9', { local: late })).toEqual(
      repeats({ kind: 'fixed', unit: 'day', every: 1, time: '09:00', anchor: '2026-12-25' }, paris('2026-12-25T09:00')),
    );
  });

  test('the New York project really runs in New York', () => {
    if (process.env.TZ !== 'America/New_York') return;
    expect(new Date(Date.UTC(2026, 11, 24)).getTimezoneOffset()).toBe(300);
  });
});

describe('parseDateInput, a repeat that names no day takes the schedule\'s', () => {
  const weekly = (weekdays: Weekday[], anchor: string, every = 1): Recurrence => ({
    kind: 'fixed',
    unit: 'week',
    every,
    weekdays,
    anchor,
  });

  test('weekly', () => {
    expect(parse('every week', { schedule: '2026-12-26' })).toEqual(repeats(weekly(['sat'], '2026-12-26'), '2026-12-26'));
  });
  test('every other week, from the scheduled week', () => {
    expect(parse('every other week', { schedule: '2027-01-02' })).toEqual(repeats(weekly(['sat'], '2027-01-02', 2), '2027-01-02'));
  });
  test('monthly', () => {
    expect(parse('every month', { schedule: '2026-12-26' })).toEqual(
      repeats({ kind: 'fixed', unit: 'month', every: 1, on: { day: 26 }, anchor: '2026-12-26' }, '2026-12-26'),
    );
  });
  test('yearly', () => {
    expect(parse('every year', { schedule: '2027-02-03' })).toEqual(
      repeats({ kind: 'fixed', unit: 'year', every: 1, month: 2, day: 3, anchor: '2027-02-03' }, '2027-02-03'),
    );
  });
  test('a timed schedule gives its own day and time, in its own zone', () => {
    // Saturday 01:00 in Tokyo is still Friday in Paris.
    const schedule = '2026-12-26T01:00+09:00[Asia/Tokyo]';
    expect(parse('every week', { schedule })).toEqual(repeats({ ...weekly(['sat'], '2026-12-26'), time: '01:00' }, schedule));
  });
  test.each(['every week', 'every day', 'every 2 months', 'every year', 'every! 2 weeks'])('%s keeps the schedule\'s time', (text) => {
    const schedule = paris('2026-12-26T09:00');
    expect(parse(text, { schedule })).toMatchObject({ rule: { time: '09:00' }, schedule });
  });
  test('a typed time wins over the schedule\'s', () => {
    expect(parse('every week at 10', { schedule: paris('2026-12-26T09:00') })).toMatchObject({
      rule: { time: '10:00' },
      schedule: paris('2026-12-26T10:00'),
    });
  });
  test('a repeat that names its day takes no time from the schedule', () => {
    expect(parse('every saturday', { schedule: paris('2026-12-26T09:00') })).toEqual(repeats(weekly(['sat'], '2026-12-26'), '2026-12-26'));
  });
  test('a named day or a typed start wins over the schedule', () => {
    expect(parse('every monday', { schedule: '2026-12-26' })).toMatchObject({ schedule: '2026-12-28' });
    expect(parse('every week starting jan 11', { schedule: '2026-12-26' })).toEqual(repeats(weekly(['mon'], '2027-01-11'), '2027-01-11'));
  });
});

describe('parseLength', () => {
  test.each([
    ['45m', 'PT45M'],
    ['45 min', 'PT45M'],
    ['2h', 'PT2H'],
    ['1 day', 'P1D'],
    ['an hour', 'PT1H'],
    ['  2  Hours ', 'PT2H'],
    ['366 days', 'P366D'],
  ])('%s', (text, duration) => {
    expect(parseLength(text)).toBe(duration);
  });

  test.each(['', 'soon', '0m', '1.5h', '400 days', '45', 'in 45m'])('"%s" is not understood', (text) => {
    expect(parseLength(text)).toBeNull();
  });
});
