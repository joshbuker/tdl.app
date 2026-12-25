import { describe, expect, test } from 'vitest';
import {
  firstOccurrence,
  isOccurrence,
  isRecurring,
  nextOccurrence,
  parseDateValue,
  quickRepeat,
  type DateValue,
  type Recurrence,
} from '../src/index.ts';

const ZONE = 'Europe/Paris';

/** The context at a wall-clock moment in Paris, e.g. `2026-12-24T15:00`. */
const at = (local: string) => ({
  now: Temporal.ZonedDateTime.from(`${local}[${ZONE}]`).toInstant(),
  timeZone: ZONE,
});
/** Noon on a day in Paris. */
const on = (day: string) => at(`${day}T12:00`);

const weekly = (weekdays: ('mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun')[], anchor: string, extra: Partial<{ every: number; time: string }> = {}): Recurrence => ({
  kind: 'fixed',
  unit: 'week',
  every: 1,
  weekdays,
  anchor,
  ...extra,
});

const next = (recurrence: Recurrence, occurrence: string, ctx: ReturnType<typeof at>, schedule = occurrence) =>
  nextOccurrence({ recurrence, schedule, occurrence }, ctx);

const value = (text: string): DateValue => {
  const parsed = parseDateValue(text);
  if (parsed === null) throw new Error(text);
  return parsed;
};

describe('isRecurring', () => {
  test('needs both a rule and a schedule', () => {
    const rule: Recurrence = { kind: 'afterCompletion', unit: 'day', every: 1 };
    expect(isRecurring({ recurrence: rule, schedule: '2026-12-24' })).toBe(true);
    expect(isRecurring({ recurrence: rule, schedule: null })).toBe(false);
    expect(isRecurring({ recurrence: null, schedule: '2026-12-24' })).toBe(false);
  });
});

describe('nextOccurrence, fixed weekly', () => {
  const monday = weekly(['mon'], '2026-12-21');

  test('completed late, on the Wednesday after', () => {
    expect(next(monday, '2026-12-21', on('2026-12-23'))).toBe('2026-12-28');
  });

  test('completed early, on the Saturday before', () => {
    expect(next(monday, '2026-12-21', on('2026-12-19'))).toBe('2026-12-28');
  });

  test('completed on the day', () => {
    expect(next(monday, '2026-12-21', on('2026-12-21'))).toBe('2026-12-28');
  });

  test('moved to the Friday before and completed then', () => {
    expect(next(monday, '2026-12-28', on('2026-12-25'), '2026-12-25')).toBe('2027-01-04');
  });

  test('every 2 weeks on Monday and Thursday', () => {
    const rule = weekly(['mon', 'thu'], '2026-12-28', { every: 2 });
    expect(next(rule, '2026-12-28', on('2026-12-28'))).toBe('2026-12-31');
    expect(next(rule, '2026-12-31', on('2026-12-31'))).toBe('2027-01-11');
  });

  test('every weekday, from Friday to Monday', () => {
    const rule = weekly(['mon', 'tue', 'wed', 'thu', 'fri'], '2026-12-21');
    expect(next(rule, '2026-12-25', on('2026-12-25'))).toBe('2026-12-28');
  });

  test('a rescheduled time comes back: Monday 9:00 moved to 14:00', () => {
    const rule = weekly(['mon'], '2026-12-28', { time: '09:00' });
    expect(next(rule, '2026-12-28T09:00+01:00[Europe/Paris]', at('2026-12-28T14:00'), '2026-12-28T14:00+01:00[Europe/Paris]')).toBe(
      '2027-01-04T09:00+01:00[Europe/Paris]',
    );
  });
});

describe('nextOccurrence, after completion', () => {
  test('4 weeks after, at the rule time', () => {
    const rule: Recurrence = { kind: 'afterCompletion', unit: 'week', every: 4, time: '10:00' };
    expect(next(rule, '2027-02-01T10:00+01:00[Europe/Paris]', on('2027-03-10'))).toBe('2027-04-07T10:00+02:00[Europe/Paris]');
  });

  test('the rule time, not a rescheduled one', () => {
    const rule: Recurrence = { kind: 'afterCompletion', unit: 'week', every: 4, time: '10:00' };
    expect(next(rule, '2027-02-01T10:00+01:00[Europe/Paris]', on('2027-03-10'), '2027-02-01T16:00+01:00[Europe/Paris]')).toBe(
      '2027-04-07T10:00+02:00[Europe/Paris]',
    );
  });

  test('date-only stays date-only', () => {
    const rule: Recurrence = { kind: 'afterCompletion', unit: 'week', every: 4 };
    expect(next(rule, '2027-02-01', on('2027-03-10'))).toBe('2027-04-07');
  });

  test('a month after the 31st is the last day of the next month', () => {
    const rule: Recurrence = { kind: 'afterCompletion', unit: 'month', every: 1 };
    expect(next(rule, '2027-01-01', on('2027-01-31'))).toBe('2027-02-28');
  });
});

describe('nextOccurrence, monthly and yearly', () => {
  test('the 31st falls on the last day of short months, and comes back', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'month', every: 1, on: { day: 31 }, anchor: '2027-01-31' };
    expect(next(rule, '2027-01-31', on('2027-01-31'))).toBe('2027-02-28');
    expect(next(rule, '2027-02-28', on('2027-02-28'))).toBe('2027-03-31');
  });

  test('29 February falls on 28 February in 2027', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'year', every: 1, month: 2, day: 29, anchor: '2024-02-29' };
    expect(next(rule, '2026-02-28', on('2026-12-24'))).toBe('2027-02-28');
    expect(next(rule, '2027-02-28', on('2027-02-28'))).toBe('2028-02-29');
  });

  test('every 3 months keeps its anchor when one occurrence is rescheduled', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'month', every: 3, on: { day: 15 }, anchor: '2027-01-15' };
    expect(next(rule, '2027-01-15', on('2027-01-20'), '2027-01-20')).toBe('2027-04-15');
  });

  test('the 2nd Tuesday', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'month', every: 1, on: { nth: 2, weekday: 'tue' }, anchor: '2026-12-08' };
    expect(next(rule, '2026-12-08', on('2026-12-24'))).toBe('2027-01-12');
  });

  test('the last day', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'month', every: 1, on: { last: true }, anchor: '2026-11-30' };
    expect(next(rule, '2026-11-30', on('2026-12-24'))).toBe('2026-12-31');
    expect(next(rule, '2027-01-31', on('2027-01-31'))).toBe('2027-02-28');
  });

  test('the last Friday', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'month', every: 1, on: { nth: -1, weekday: 'fri' }, anchor: '2026-11-27' };
    expect(next(rule, '2026-11-27', on('2026-12-24'))).toBe('2026-12-25');
    expect(next(rule, '2026-12-25', on('2026-12-25'))).toBe('2027-01-29');
  });
});

describe('nextOccurrence, daily at a time', () => {
  const daily: Recurrence = { kind: 'fixed', unit: 'day', every: 1, time: '09:00', anchor: '2026-12-01' };

  test('due yesterday, completed before the time: today', () => {
    expect(next(daily, '2026-12-23T09:00+01:00[Europe/Paris]', at('2026-12-24T08:00'))).toBe('2026-12-24T09:00+01:00[Europe/Paris]');
  });

  test('due yesterday, completed after the time: tomorrow', () => {
    expect(next(daily, '2026-12-23T09:00+01:00[Europe/Paris]', at('2026-12-24T15:00'))).toBe('2026-12-25T09:00+01:00[Europe/Paris]');
  });
});

describe('nextOccurrence, an old anchor (Review Focus 1)', () => {
  test('a daily rule anchored 30 years ago answers by arithmetic, within 5 ms', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '1996-12-24' };
    expect(next(rule, '1996-12-24', on('2026-12-24'))).toBe('2026-12-25');
    const times = Array.from({ length: 5 }, () => {
      const start = performance.now();
      next(rule, '1996-12-24', on('2026-12-24'));
      return performance.now() - start;
    });
    expect(Math.min(...times)).toBeLessThan(5);
  });

  test('every 2 weeks from 2019 keeps its parity', () => {
    // 2019-01-07 is a Monday; 2026-12-21 is 415 weeks later (odd) and 2026-12-28 is 416 (even).
    const rule = weekly(['mon'], '2019-01-07', { every: 2 });
    expect(next(rule, '2019-01-07', on('2026-12-24'))).toBe('2026-12-28');
    expect(next(rule, '2026-12-28', on('2026-12-28'))).toBe('2027-01-11');
  });
});

describe('nextOccurrence, daylight saving (Review Focus 2)', () => {
  test('every day at 02:30 across the spring-forward night', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'day', every: 1, time: '02:30', anchor: '2027-03-01' };
    const springDay = next(rule, '2027-03-27T02:30+01:00[Europe/Paris]', at('2027-03-27T03:00'));
    expect(springDay).toBe('2027-03-28T03:30+02:00[Europe/Paris]');
    expect(next(rule, springDay, at('2027-03-28T04:00'))).toBe('2027-03-29T02:30+02:00[Europe/Paris]');
  });

  test('every Sunday at 09:00 across the autumn change', () => {
    const rule = weekly(['sun'], '2027-10-03', { time: '09:00' });
    expect(next(rule, '2027-10-24T09:00+02:00[Europe/Paris]', at('2027-10-24T10:00'))).toBe('2027-10-31T09:00+01:00[Europe/Paris]');
  });
});

describe('firstOccurrence', () => {
  const now = at('2026-12-24T15:00');

  test('daily at 9:00 with no schedule, at 15:00: tomorrow at 9:00', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'day', every: 1, time: '09:00', anchor: '2026-12-24' };
    expect(firstOccurrence(rule, null, now)).toBe('2026-12-25T09:00+01:00[Europe/Paris]');
  });

  test('date-only daily: today', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-24' };
    expect(firstOccurrence(rule, null, now)).toBe('2026-12-24');
  });

  test('keeps a schedule that is an occurrence', () => {
    expect(firstOccurrence(weekly(['sat'], '2026-12-26'), '2026-12-26', now)).toBe('2026-12-26');
  });

  test('a schedule that is not an occurrence moves to the first one', () => {
    expect(firstOccurrence(weekly(['sat'], '2026-12-26'), '2026-12-25', now)).toBe('2026-12-26');
  });

  test('a timed rule moves a schedule on an occurrence day to the rule time', () => {
    expect(firstOccurrence(weekly(['sat'], '2026-12-26', { time: '09:00' }), '2026-12-26T14:00+01:00[Europe/Paris]', now)).toBe(
      '2026-12-26T09:00+01:00[Europe/Paris]',
    );
  });

  test('keeps a past schedule that is an occurrence', () => {
    expect(firstOccurrence(weekly(['sat'], '2026-12-19'), '2026-12-19', now)).toBe('2026-12-19');
  });

  test('today is the account zone\'s, not the schedule\'s', () => {
    // 23:30 in Paris on the 24th is already the 25th in Tokyo; date-only daily rule, schedule a Tokyo date-time not on the rule.
    const rule: Recurrence = { kind: 'afterCompletion', unit: 'day', every: 1 };
    expect(firstOccurrence(rule, null, at('2026-12-24T23:30'))).toBe('2026-12-24');
    const daily: Recurrence = { kind: 'fixed', unit: 'day', every: 2, anchor: '2026-12-24' };
    expect(firstOccurrence(daily, '2026-12-25T10:00+09:00[Asia/Tokyo]', at('2026-12-24T23:30'))).toBe('2026-12-24');
  });

  test('after completion with no schedule: today', () => {
    expect(firstOccurrence({ kind: 'afterCompletion', unit: 'week', every: 2 }, null, now)).toBe('2026-12-24');
  });
});

describe('isOccurrence', () => {
  test('matches the rule days only', () => {
    const rule = weekly(['mon', 'thu'], '2026-12-28', { every: 2 });
    expect(isOccurrence(rule, Temporal.PlainDate.from('2026-12-31'))).toBe(true);
    expect(isOccurrence(rule, Temporal.PlainDate.from('2027-01-04'))).toBe(false);
    expect(isOccurrence(rule, Temporal.PlainDate.from('2027-01-11'))).toBe(true);
    expect(isOccurrence(rule, Temporal.PlainDate.from('2027-01-12'))).toBe(false);
  });
});

describe('quickRepeat', () => {
  const saturday = value('2026-12-26T09:00+01:00[Europe/Paris]');

  test('weekly on the day, keeping its time', () => {
    expect(quickRepeat('weekly', saturday)).toEqual({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['sat'], time: '09:00', anchor: '2026-12-26' });
  });

  test('monthly on the day number', () => {
    expect(quickRepeat('monthly', saturday)).toEqual({ kind: 'fixed', unit: 'month', every: 1, on: { day: 26 }, time: '09:00', anchor: '2026-12-26' });
  });

  test('yearly on the date', () => {
    expect(quickRepeat('yearly', saturday)).toEqual({ kind: 'fixed', unit: 'year', every: 1, month: 12, day: 26, time: '09:00', anchor: '2026-12-26' });
  });

  test('weekdays', () => {
    expect(quickRepeat('weekdays', saturday)).toEqual({
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      time: '09:00',
      anchor: '2026-12-26',
    });
  });

  test('daily from a date has no time', () => {
    expect(quickRepeat('daily', value('2026-12-26'))).toEqual({ kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-26' });
  });
});
