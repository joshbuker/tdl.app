import { describe, expect, test } from 'vitest';
import { parseDateInput, parseLength, type DateInputField, type ParsedDateInput, type Recurrence, type Weekday } from '../src/index.ts';
import { date, ONE_OFFS, paris, REPEATS, repeats } from './typed-date-phrases.ts';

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

describe('parseDateInput, one-off dates', () => {
  test.each(ONE_OFFS)('%s', (text, expected) => {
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

/** Every start of the week, from every day of one. */
const WEEKS = [1, 2, 3, 4, 5, 6, 7].flatMap((weekStart) =>
  ['21', '22', '23', '24', '25', '26', '27'].map((day) => [weekStart, `2026-12-${day}`] as const),
);
const dayOfResult = (parsed: ParsedDateInput): Temporal.PlainDate =>
  Temporal.PlainDate.from((parsed.kind === 'date' ? parsed.value : '').replace(/T.*/, ''));

describe('parseDateInput, next week', () => {
  // Thursday, December 24th.
  test.each<[number, string, string]>([
    [1, '2026-12-28', '2027-01-01'],
    [7, '2026-12-27', '2027-01-01'],
    [6, '2026-12-26', '2027-01-01'],
  ])('with weeks starting on day %i, it starts on %s and is due on %s', (weekStart, first, friday) => {
    expect(parse('next week', { weekStart })).toEqual(date(first));
    expect(parse('next week', { weekStart, field: 'prioritize' })).toEqual(date(first));
    expect(parse('next week', { weekStart, field: 'deadline' })).toEqual(date(friday));
  });

  test.each(WEEKS)('with weeks starting on day %i, on %s, a deadline is the Friday of the week it is for the others', (weekStart, today) => {
    const at = { weekStart, local: `${today}T15:00` };
    const first = dayOfResult(parse('next week', at));
    const due = dayOfResult(parse('next week', { ...at, field: 'deadline' }));
    expect(first.dayOfWeek).toBe(weekStart);
    expect(Temporal.PlainDate.from(today).until(first).days).toBeGreaterThan(0);
    expect(Temporal.PlainDate.from(today).until(first).days).toBeLessThan(8);
    expect(due.dayOfWeek).toBe(5);
    expect(first.until(due).days).toBeGreaterThanOrEqual(0);
    expect(first.until(due).days).toBeLessThan(7);
    // That Friday has a name of its own, the same in every field.
    for (const field of ['schedule', 'deadline', 'prioritize'] as const) {
      expect(parse('end of next week', { ...at, field })).toEqual(date(due.toString()));
    }
  });

  test.each(['next week at 5pm', 'next week 5pm', '5pm next week', 'at 5pm next week'])('%s keeps its time', (text) => {
    expect(parse(text)).toEqual(date(paris('2026-12-28T17:00')));
    expect(parse(text, { field: 'deadline' })).toEqual(date(paris('2027-01-01T17:00')));
  });

  test('the end of it keeps its time too', () => {
    expect(parse('end of next week at 5pm')).toEqual(date(paris('2027-01-01T17:00')));
    expect(parse('end of next week at blah')).toEqual({ kind: 'none' });
  });

  test('next friday, in 1 week and next month are the same for a deadline', () => {
    for (const text of ['next friday', 'in 1 week', 'next month']) {
      expect(parse(text, { field: 'deadline' })).toEqual(parse(text));
    }
  });

  test('a repeat that starts next week starts on its first day', () => {
    expect(parse('every day starting next week')).toMatchObject({ schedule: '2026-12-28' });
  });
});

describe('parseDateInput, a weekday that has passed', () => {
  test.each([
    ['last monday', date('2026-12-21')],
    ['past monday', date('2026-12-21')],
    ['on last monday', date('2026-12-21')],
    ['last thursday', date('2026-12-17')], // today is one
    ['last fri', date('2026-12-18')],
    ['last monday at 3pm', date(paris('2026-12-21T15:00'))],
    ['last monday 3pm', date(paris('2026-12-21T15:00'))],
    ['3pm last monday', date(paris('2026-12-21T15:00'))],
    ['last monday at 3pm for 2 hours', date(paris('2026-12-21T15:00'), 'PT2H')],
  ])('%s', (text, expected) => {
    expect(parse(text)).toEqual(expected);
    expect(parse(text, { weekStart: 7 })).toEqual(expected);
  });

  test('last monday on a Monday is a week ago', () => {
    expect(parse('last monday', { local: '2026-12-28T15:00' })).toEqual(date('2026-12-21'));
  });

  test('with a time that makes no sense it is not understood', () => {
    expect(parse('last monday at blah')).toEqual({ kind: 'none' });
  });
});

describe('parseDateInput, small words', () => {
  test.each(['on may 5', 'on 5 may', 'on may 5th', 'on 5th of may'])('%s', (text) => {
    expect(parse(text)).toEqual(date('2027-05-05'));
  });

  test('on, with a time or a year', () => {
    expect(parse('on dec 28 at 5pm')).toEqual(date(paris('2026-12-28T17:00')));
    expect(parse('on may 5 2028')).toEqual(date('2028-05-05'));
  });

  test.each(['on may', 'on 5', 'on'])('%j is not understood', (text) => {
    expect(parse(text)).toEqual({ kind: 'none' });
  });

  test.each(['2 a', '5 p', 'at 5 p', 'tomorrow 5 p', 'tomorrow at 2 a', '10:30 p', '5 p to 6 p', 'every day at 5 p'])(
    'a lone letter is not a time: %s',
    (text) => {
      expect(parse(text)).toEqual({ kind: 'none' });
    },
  );

  test.each(['5 pm', '5pm', '5 p.m.', '5 PM'])('%s is', (text) => {
    expect(parse(text)).toEqual(date(paris('2026-12-24T17:00')));
  });
});

describe('parseDateInput, recurrences', () => {
  test.each(REPEATS)('%s (schedule %s)', (text, schedule, expected) => {
    expect(parse(text, { schedule })).toEqual(expected);
  });

  // As in one-offs: "tomorrow night at 9" is 21:00.
  test.each<[string, Recurrence, string]>([
    ['every night at 9', { kind: 'fixed', unit: 'day', every: 1, time: '21:00', anchor: '2026-12-24' }, '2026-12-24T21:00'],
    ['every evening at 7:30', { kind: 'fixed', unit: 'day', every: 1, time: '19:30', anchor: '2026-12-24' }, '2026-12-24T19:30'],
    ['every night at 9pm', { kind: 'fixed', unit: 'day', every: 1, time: '21:00', anchor: '2026-12-24' }, '2026-12-24T21:00'],
    ['every other night at 9', { kind: 'fixed', unit: 'day', every: 2, time: '21:00', anchor: '2026-12-24' }, '2026-12-24T21:00'],
    ['every monday night at 9', { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], time: '21:00', anchor: '2026-12-28' }, '2026-12-28T21:00'],
    ['every night at 12', { kind: 'fixed', unit: 'day', every: 1, time: '00:00', anchor: '2026-12-25' }, '2026-12-25T00:00'],
    ['every night at 12:30', { kind: 'fixed', unit: 'day', every: 1, time: '00:30', anchor: '2026-12-25' }, '2026-12-25T00:30'],
    ['every night at midnight', { kind: 'fixed', unit: 'day', every: 1, time: '00:00', anchor: '2026-12-25' }, '2026-12-25T00:00'],
    ['every night 9:30', { kind: 'fixed', unit: 'day', every: 1, time: '21:30', anchor: '2026-12-24' }, '2026-12-24T21:30'],
    ['every! night at 9', { kind: 'afterCompletion', unit: 'day', every: 1, time: '21:00' }, '2026-12-24T21:00'],
  ])('%s is in the evening', (text, rule, at) => {
    expect(parse(text)).toEqual(repeats(rule, paris(at)));
  });

  test('twelve at night is noon only when it says so', () => {
    expect(parse('every night at 12pm')).toMatchObject({ rule: { time: '12:00' } });
    // One-offs are chrono's.
    expect(parse('tomorrow night at 12')).toEqual(date(paris('2026-12-25T12:00')));
  });

  test.each([
    ['every friday 5pm', 'every friday at 5pm'],
    ['every friday 5 pm', 'every friday at 5pm'],
    ['every friday 5 p.m.', 'every friday at 5pm'],
    ['every weekday 9:30', 'every weekday at 9:30'],
    ['every day noon', 'every day at noon'],
    ['every day midnight', 'every day at midnight'],
    ['every dec 26 5pm', 'every dec 26 at 5pm'],
    ['every! 2 weeks 5pm', 'every! 2 weeks at 5pm'],
    ['2 weeks after I finish it 5pm', '2 weeks after I finish it at 5pm'],
    ['every friday 5pm starting jan 11', 'every friday at 5pm starting jan 11'],
    ['the 1st of every month', 'every 1st'],
    ['1st of every month', 'every 1st'],
    ['on the 1st of every month', 'every 1st'],
    ['the first of every month', 'every 1st'],
    ['on the 15th of every month at 9', 'every 15th at 9'],
    ['the 15th of every month 5pm', 'every 15th at 5pm'],
    ['the last day of every month', 'every last day'],
    ['the 3rd friday of every month', 'every 3rd friday'],
  ])('%s is %s', (text, same) => {
    expect(parse(same)).toMatchObject({ kind: 'recurrence' });
    expect(parse(text)).toEqual(parse(same));
  });

  test.each(['every friday 5', 'every friday 5 to 6pm', 'every friday 25:00', 'every 5pm', 'every second', 'the 40th of every month', 'monday of every month'])(
    '%j is not understood',
    (text) => {
      expect(parse(text)).toEqual({ kind: 'none' });
    },
  );

  test.each(['every week start on monday', 'every week starting on monday', 'every week start monday'])('%s', (text) => {
    expect(parse(text)).toEqual(
      repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2026-12-28' }, '2026-12-28'),
    );
  });

  test.each(['every week starting on jan 11', 'every week start on jan 11', 'every week start jan 11'])('%s', (text) => {
    expect(parse(text)).toEqual(
      repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2027-01-11' }, '2027-01-11'),
    );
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
