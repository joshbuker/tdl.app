import { describe, expect, test } from 'vitest';
import { parseDateInput, parseLength, type DateInputField, type ParsedDateInput, type Recurrence, type Weekday } from '../src/index.ts';
import { date, ONE_OFFS, paris, REPEATS, repeats } from './typed-date-phrases.ts';

// Also run under TZ=America/New_York and TZ=Asia/Tokyo (the `domain-new-york` and `domain-tokyo`
// projects): the machine's zone must not leak in.

const ZONE = 'Europe/Paris';

/** Typed text at a wall-clock moment in Paris; Thursday 2026-12-24 15:00 unless given. */
const parse = (
  text: string,
  options: { field?: DateInputField; schedule?: string | null; local?: string; weekStart?: number; zone?: string } = {},
): ParsedDateInput =>
  parseDateInput(text, options.field ?? 'schedule', {
    now: Temporal.ZonedDateTime.from(`${options.local ?? '2026-12-24T15:00'}[${options.zone ?? ZONE}]`).toInstant(),
    timeZone: options.zone ?? ZONE,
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

describe('parseDateInput, a time range on a day of next or last week', () => {
  test('on that day in every field, by the week start setting', () => {
    for (const field of ['schedule', 'deadline', 'prioritize'] as const) {
      expect(parse('next sunday 3pm to 5pm', { field })).toEqual(date(paris('2027-01-03T15:00'), 'PT2H'));
      expect(parse('next sunday 3pm to 5pm', { field, weekStart: 7 })).toEqual(date(paris('2026-12-27T15:00'), 'PT2H'));
    }
    expect(parse('next week 3pm to 5pm', { field: 'deadline' })).toEqual(date(paris('2027-01-01T15:00'), 'PT2H'));
  });

  test.each(['next friday 3pm to', 'next friday 3pm to blah', 'next friday 3pm to 5pm for 2h', 'next friday 3pm to 3pm', 'next friday 3pm to monday 5pm'])(
    '%j is not understood',
    (text) => {
      expect(parse(text)).toEqual({ kind: 'none' });
    },
  );

  test('after a comma, as after a space', () => {
    expect(parse('next week, 5pm')).toEqual(date(paris('2026-12-28T17:00')));
    expect(parse('next week, 3pm to 5pm')).toEqual(date(paris('2026-12-28T15:00'), 'PT2H'));
    expect(parse('next sunday, 5pm', { weekStart: 7 })).toEqual(date(paris('2026-12-27T17:00')));
  });

  test.each([
    ['next friday, jan 1', date('2027-01-01')],
    ['next tuesday, dec 29', date('2026-12-29')],
    ['next tuesday, 5 jan', date('2027-01-05')],
    ['next friday, 1 jan at 3pm', date(paris('2027-01-01T15:00'))],
    ['next friday, before 5pm', date(paris('2027-01-01T17:00'))],
  ])('a comma can come before a date too: %s', (text, expected) => {
    expect(parse(text)).toEqual(expected);
  });

  // chrono has days of its own for these: a Friday to come, and the week after with weeks from Sunday.
  test('what follows a comma never moves the day', () => {
    expect(parse('last friday, morning')).toEqual({ kind: 'none' });
    expect(parse('next sunday, before 5pm', { weekStart: 7 })).toEqual({ kind: 'none' });
    expect(parse('next sunday, before 5pm')).toEqual(date(paris('2027-01-03T17:00')));
  });

  test('a bare number after a comma is not a time', () => {
    expect(parse('next friday, 9')).toEqual({ kind: 'none' });
    expect(parse('next friday, at 9')).toEqual(date(paris('2027-01-01T09:00')));
  });

  // chrono takes "next week" for a week from today.
  test('"next week" and a comma are never handed to chrono', () => {
    for (const text of ['next week, morning', 'next week, jan 5', 'end of next week, jan 1', 'next week, blah']) {
      expect(parse(text)).toEqual({ kind: 'none' });
    }
  });

  test('"10-11" is times only after "at", as on any other day', () => {
    for (const day of ['monday', 'next monday']) {
      expect(parse(`${day} 10-11`)).toEqual({ kind: 'none' });
      expect(parse(`${day} at 10-11`)).toEqual(date(paris('2026-12-28T10:00'), 'PT1H'));
    }
  });

  test('a repeat has no length', () => {
    for (const text of ['every weekday 9:30-9:45', 'every weekday from 9:30 to 9:45', 'every monday starting next friday 3pm to 5pm']) {
      expect(parse(text)).toEqual({ kind: 'none' });
    }
  });
});

describe('parseDateInput, "around" and "about"', () => {
  test.each([
    ['friday around 7pm', date(paris('2026-12-25T19:00'))],
    ['friday, about 7pm', date(paris('2026-12-25T19:00'))],
    ['tomorrow at around 17:30', date(paris('2026-12-25T17:30'))],
    ['next friday around noon', date(paris('2027-01-01T12:00'))],
    ['friday around 3pm to 5pm', date(paris('2026-12-25T15:00'), 'PT2H')],
  ])('go with a time after a day: %s', (text, expected) => {
    expect(parse(text)).toEqual(expected);
  });

  test('in a repeat too', () => {
    expect(parse('every monday around 5pm')).toEqual(parse('every monday 5pm'));
    expect(parse('every monday 5pm').kind).toBe('recurrence');
  });

  test.each(['around 7pm', 'friday around', 'friday around 7', 'friday about 12', 'friday around monday'])('%j is not understood', (text) => {
    expect(parse(text)).toEqual({ kind: 'none' });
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

  test('a part of the day is accepted, and sets no time of its own', () => {
    expect(parse('tomorrow morning')).toEqual(date('2026-12-25'));
    expect(parse('friday evening', { field: 'deadline' })).toEqual(date('2026-12-25'));
    expect(parse('12 tomorrow')).toEqual(date(paris('2026-12-25T12:00')));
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

  test.runIf(process.env.TZ === 'America/New_York')('the New York project really runs in New York', () => {
    expect(new Date(Date.UTC(2026, 11, 24)).getTimezoneOffset()).toBe(300);
  });

  test.runIf(process.env.TZ === 'Asia/Tokyo')('the Tokyo project really runs in Tokyo', () => {
    expect(new Date(Date.UTC(2026, 11, 24)).getTimezoneOffset()).toBe(-540);
  });
});

const HOURS = ['00:30', '08:00', '12:00', '12:01', '15:00', '23:30'];
/** Every hour above, in account zones behind and ahead of any the tests' machine is in. */
const MOMENTS = ['Europe/Paris', 'America/Los_Angeles', 'Pacific/Auckland'].flatMap((zone) =>
  HOURS.map((hour) => [hour, zone] as const),
);
/** What was typed at an hour of a day: its date or wall-clock time, and its length if it has one. */
const typed = (text: string, day: string, hour: string, zone: string, field?: DateInputField): string => {
  const parsed = parse(text, { local: `${day}T${hour}`, zone, ...(field && { field }) });
  if (parsed.kind !== 'date') return parsed.kind;
  const value = parsed.value.includes('T')
    ? Temporal.ZonedDateTime.from(parsed.value).toPlainDateTime().toString({ smallestUnit: 'minute' })
    : parsed.value;
  return parsed.duration === null ? value : `${value} ${parsed.duration}`;
};

describe('parseDateInput, a weekday or a date without a year, whatever the hour', () => {
  describe.each(MOMENTS)('at %s in %s', (hour, zone) => {
    // Typed, on which day, and what it means at any hour of it. 2026-12-24 is a Thursday.
    test.each([
      ['thursday', '2026-12-24', '2026-12-31'],
      ['on thursday', '2026-12-24', '2026-12-31'],
      ['thu', '2026-12-24', '2026-12-31'],
      ['friday', '2026-12-24', '2026-12-25'],
      ['wednesday', '2026-12-24', '2026-12-30'],
      ['friday at 12:15am', '2026-12-24', '2026-12-25T00:15'],
      ['wednesday 11:45pm', '2026-12-24', '2026-12-30T23:45'],
      ['thursday morning', '2026-12-24', '2026-12-31'], // a part of the day isn't a time
      ['thursday night', '2026-12-24', '2026-12-31'],
      ['this thursday', '2026-12-24', '2026-12-24'],
      ['this thursday at 9am', '2026-12-24', '2026-12-24T09:00'],
      ['thursday this week', '2026-12-24', '2026-12-24'],
      ['this friday', '2026-12-24', '2026-12-25'],
      ['next thursday', '2026-12-24', '2026-12-31'],
      ['last thursday', '2026-12-24', '2026-12-17'],
      ['tomorrow', '2026-12-24', '2026-12-25'],
      ['today', '2026-12-24', '2026-12-24'],
      ['the day after tomorrow', '2026-12-24', '2026-12-26'],
      ['the day before yesterday', '2026-12-24', '2026-12-22'],
      ['3 days after dec 24', '2026-12-24', '2026-12-27'],
      ['friday next week', '2026-12-24', '2027-01-01'],
      ['thursday next week', '2026-12-24', '2026-12-31'],
      ['monday next week at 12:15am', '2026-12-27', '2026-12-28T00:15'],
      ['sunday next week', '2026-12-27', '2027-01-03'],
      ['weekend', '2026-12-24', '2026-12-26'],
      ['weekend', '2026-12-26', '2026-12-26'], // Saturday
      ['this weekend', '2026-12-26', '2026-12-26'],
      ['next weekend', '2026-12-26', '2027-01-02'],
      ['weekend', '2026-12-27', '2027-01-02'],
      ['sunday', '2026-12-27', '2027-01-03'],

      ['dec 24', '2026-12-24', '2026-12-24'],
      ['on dec 24', '2026-12-24', '2026-12-24'],
      ['24 december', '2026-12-24', '2026-12-24'],
      ['12/24', '2026-12-24', '2026-12-24'],
      ['thursday, dec 24', '2026-12-24', '2026-12-24'],
      ['dec 24 at 9am', '2026-12-24', '2026-12-24T09:00'],
      ['dec 24 at 12:15am', '2026-12-24', '2026-12-24T00:15'],
      ['dec 24 11:45pm', '2026-12-24', '2026-12-24T23:45'],
      ['dec 23', '2026-12-24', '2027-12-23'],
      ['dec 23 11:45pm', '2026-12-24', '2027-12-23T23:45'],
      ['dec 20', '2026-12-24', '2027-12-20'],
      ['dec 25', '2026-12-24', '2026-12-25'],
      ['dec 25 at 12:15am', '2026-12-24', '2026-12-25T00:15'],
      ['dec 24 2026', '2026-12-24', '2026-12-24'],
      ['dec 20 2026', '2026-12-24', '2026-12-20'],
      ['jan 5', '2026-12-24', '2027-01-05'],

      ['jan 1', '2026-12-31', '2027-01-01'],
      ['jan 1 at 12:15am', '2026-12-31', '2027-01-01T00:15'],
      ['dec 31', '2026-12-31', '2026-12-31'],
      ['dec 31 9am', '2026-12-31', '2026-12-31T09:00'],
      ['end of december', '2026-12-31', '2026-12-31'],
      ['dec 31', '2027-01-01', '2027-12-31'],
      ['jan 1', '2027-01-01', '2027-01-01'],

      ['feb 29', '2028-02-28', '2028-02-29'],
      ['feb 29', '2028-02-29', '2028-02-29'],
      ['feb 29 at 9am', '2028-02-29', '2028-02-29T09:00'],
      ['feb 29', '2028-03-01', '2032-02-29'], // only a leap year has one
      ['feb 29', '2026-12-24', '2028-02-29'],
      ['29th of february', '2026-12-24', '2028-02-29'],
      ['feb 29 9am', '2027-01-01', '2028-02-29T09:00'],
      ['feb 29', '2097-01-01', '2104-02-29'], // 2100 isn't one
      ['feb 30', '2027-01-01', 'none'],
      ['feb 29 2027', '2027-01-01', 'none'],
      ['feb 28', '2028-02-28', '2028-02-28'],
      ['end of february', '2028-02-29', '2028-02-29'],
      ['end of february', '2028-02-28', '2028-02-29'],
      ['end of february', '2028-03-01', '2029-02-28'],
      ['end of february', '2027-06-01', '2028-02-29'],
      ['last day of february', '2026-12-24', '2027-02-28'],
    ])('%s, on %s', (text, day, expected) => {
      for (const field of ['schedule', 'deadline', 'prioritize'] as const) {
        expect(typed(text, day, hour, zone, field)).toBe(expected);
      }
    });

    // With a time, today's weekday is today only if that time is still to come.
    test.each([
      ['thursday 9am', '09:00', ''],
      ['thursday at 12pm', '12:00', ''],
      ['thursday noon', '12:00', ''],
      ['3pm on thursday', '15:00', ''],
      ['thursday at 5pm', '17:00', ''],
      ['thursday 11:30pm', '23:30', ''],
      ['thursday 3pm to 5pm', '15:00', ' PT2H'],
      ['thursday 10pm to 1am', '22:00', ' PT3H'],
      ['thursday 3pm to friday 5pm', '15:00', ' PT26H'],
      ['thursday 5pm for 2 hours', '17:00', ' PT2H'],
      ['10pm to 1am thursday', '22:00', ' PT3H'],
      ['10pm to 1am on thursday', '22:00', ' PT3H'],
      ['10pm-1am thursday', '22:00', ' PT3H'],
      ['3pm to 5pm thursday', '15:00', ' PT2H'],
      ['thursday 3pm to thursday 5pm', '15:00', ' PT2H'],
      ['thursday 5pm to thursday 3pm', '17:00', ' PT166H'],
      ['thursday 3pm to this friday 5pm', '15:00', ' PT26H'],
      ['3pm thursday to 5pm friday', '15:00', ' PT26H'],
    ])('%s, on that day', (text, time, length) => {
      const day = time > hour ? '2026-12-24' : '2026-12-31';
      expect(typed(text, '2026-12-24', hour, zone)).toBe(`${day}T${time}${length}`);
    });

    test.each([
      ['tomorrow 10pm to 1am', '2026-12-24', '2026-12-25T22:00 PT3H'],
      ['tomorrow 10pm to 4pm', '2026-12-24', '2026-12-25T22:00 PT18H'],
      ['friday 10pm to 1am', '2026-12-24', '2026-12-25T22:00 PT3H'],
      ['dec 24 9am to 11am', '2026-12-24', '2026-12-24T09:00 PT2H'],
      ['dec 24 10pm to 1am', '2026-12-24', '2026-12-24T22:00 PT3H'],
      ['dec 20 10pm to 1am', '2026-12-24', '2027-12-20T22:00 PT3H'],
      ['dec 31 10pm to 1am', '2026-12-31', '2026-12-31T22:00 PT3H'],
      ['dec 24 3pm to dec 25 5pm', '2026-12-24', '2026-12-24T15:00 PT26H'],
      ['feb 28 10pm to 1am', '2027-06-01', '2028-02-28T22:00 PT3H'],
      ['feb 28 10pm to 1am', '2028-06-01', '2029-02-28T22:00 PT3H'],
      // The day after the times is the first one's.
      ['10pm to 1am friday', '2026-12-24', '2026-12-25T22:00 PT3H'],
      ['10pm to 1am on friday', '2026-12-24', '2026-12-25T22:00 PT3H'],
      ['from 10pm to 1am friday', '2026-12-24', '2026-12-25T22:00 PT3H'],
      ['5pm to 3pm friday', '2026-12-24', '2026-12-25T17:00 PT22H'],
      ['10pm to 1am friday next week', '2026-12-24', '2027-01-01T22:00 PT3H'],
      ['10pm to 1am this thursday', '2026-12-24', '2026-12-24T22:00 PT3H'],
      ['10pm to 1am dec 20', '2026-12-24', '2027-12-20T22:00 PT3H'],
      ['10pm to 1am dec 24', '2026-12-24', '2026-12-24T22:00 PT3H'],
      ['10pm to 1am dec 31', '2026-12-31', '2026-12-31T22:00 PT3H'],
      ['10pm to 1am feb 29', '2026-12-24', '2028-02-29T22:00 PT3H'],
      ['10pm to 1am tomorrow', '2026-12-24', '2026-12-25T22:00 PT3H'],
      // "next" and "this" are about the day they stand with.
      ['friday 3pm to next monday 5pm', '2026-12-24', '2026-12-25T15:00 PT74H'],
      ['friday 3pm to monday next week 5pm', '2026-12-24', '2026-12-25T15:00 PT74H'],
      ['tomorrow 3pm to next friday 5pm', '2026-12-24', '2026-12-25T15:00 PT170H'],
      ['this thursday 3pm to next friday 5pm', '2026-12-24', '2026-12-24T15:00 PT194H'],
      ['3pm this thursday to 5pm next friday', '2026-12-24', '2026-12-24T15:00 PT194H'],
      ['this thursday 3pm to thursday 5pm', '2026-12-24', '2026-12-24T15:00 PT2H'],
      ['friday next week 3pm to monday 5pm', '2026-12-24', '2027-01-01T15:00 PT74H'],
      ['friday next week 3pm to next monday 5pm', '2026-12-24', '2027-01-01T15:00 PT74H'],
      ['jan 22 3pm to next friday 5pm', '2026-12-24', '2027-01-22T15:00 PT2H'],
      // chrono takes these two for each other when the end's day, read alone, comes first.
      ['friday next week 3pm to monday 5pm', '2026-12-28', '2027-01-08T15:00 PT74H'],
      ['jan 5 2027 3pm to friday 5pm', '2026-12-24', '2027-01-05T15:00 PT74H'],
      // A year typed with the end is the start's too.
      ['dec 28 3pm to dec 30 2028 5pm', '2026-12-24', '2028-12-28T15:00 PT50H'],
      ['dec 20 3pm to dec 22 2026 5pm', '2026-12-24', '2026-12-20T15:00 PT50H'],
      ['dec 31 10pm to jan 1 2027 2am', '2026-12-24', '2026-12-31T22:00 PT4H'],
      ['dec 20 3pm to tomorrow 5pm', '2026-12-24', '2026-12-20T15:00 PT122H'],
      ['feb 29 3pm to mar 1 5pm', '2026-12-24', '2028-02-29T15:00 PT26H'],
      // An end that isn't after its start is a week later.
      ['friday 5pm to friday 3pm', '2026-12-24', '2026-12-25T17:00 PT166H'],
      ['friday 3pm to thursday 5pm', '2026-12-24', '2026-12-25T15:00 PT146H'],
    ])('the range %s, on %s', (text, day, expected) => {
      expect(typed(text, day, hour, zone)).toBe(expected);
    });

    // A time alone starts today, or tomorrow once it has passed, unless the end is before that.
    test('from a time alone to a time on a day', () => {
      const range = (text: string) => typed(text, '2026-12-24', hour, zone);
      const passed = hour > '15:00';
      expect(range('3pm to tomorrow 5pm')).toBe(passed ? '2026-12-25T15:00 PT2H' : '2026-12-24T15:00 PT26H');
      expect(range('3pm to friday 5pm')).toBe(passed ? '2026-12-25T15:00 PT2H' : '2026-12-24T15:00 PT26H');
      expect(range('3pm to dec 28 5pm')).toBe(passed ? '2026-12-25T15:00 PT74H' : '2026-12-24T15:00 PT98H');
      expect(range('3pm to today 5pm')).toBe('2026-12-24T15:00 PT2H');
      expect(range('10pm to tomorrow 1am')).toBe('2026-12-24T22:00 PT3H');
    });

    test('from thursday to the friday of next week', () => {
      const [start, length] = hour < '15:00' ? ['2026-12-24', 'PT194H'] : ['2026-12-31', 'PT26H'];
      expect(typed('thursday 3pm to next friday 5pm', '2026-12-24', hour, zone)).toBe(`${start}T15:00 ${length}`);
    });

    test.each([
      ['2 days after thursday', '2027-01-02'],
      ['2 days before thursday', '2026-12-29'],
      ['the day after thursday', '2027-01-01'],
      ['a week after thursday', '2027-01-07'],
      ['2 days after thu', '2027-01-02'],
      ['2 days after thursday 5pm', '2027-01-02T17:00'],
      ['2 days after thursday 3pm to 5pm', '2027-01-02T15:00 PT2H'],
      ['2 days after this thursday', '2026-12-26'],
      ['2 days after monday', '2026-12-30'],
      ['2 days before friday', '2026-12-23'],
      ['2 days after thursday next week', '2027-01-02'],
      ['2 days after next thursday', '2027-01-02'],
    ])('%s counts from the day that weekday alone would be', (text, expected) => {
      expect(typed(text, '2026-12-24', hour, zone)).toBe(expected);
    });

    // A time alone is today's until it has passed, and one that is now is still today's.
    test.each([
      ['9am', '09:00'],
      ['noon', '12:00'],
      ['at 3pm', '15:00'],
      ['11:30pm', '23:30'],
      ['5pm utc', '17:00'], // the zone isn't read
    ])('%s', (text, time) => {
      expect(typed(text, '2026-12-24', hour, zone)).toBe(`${time >= hour ? '2026-12-24' : '2026-12-25'}T${time}`);
    });

    test('the start of a repeat', () => {
      const start = (text: string) => parse(text, { local: `2026-12-24T${hour}`, zone });
      expect(start('every day starting thursday')).toMatchObject({ schedule: '2026-12-31' });
      expect(start('every day starting this thursday')).toMatchObject({ schedule: '2026-12-24' });
      expect(start('every day starting dec 24')).toMatchObject({ schedule: '2026-12-24' });
      expect(start('every thursday')).toMatchObject({ schedule: '2026-12-24' });
    });
  });

  test('a time a few seconds ago has passed', () => {
    expect(parse('thursday 3pm', { local: '2026-12-24T15:00:20' })).toEqual(date(paris('2026-12-31T15:00')));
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
