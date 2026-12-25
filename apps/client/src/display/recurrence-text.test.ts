import type { Recurrence } from '@tdl/domain';
import { describe, expect, test, vi } from 'vitest';
import enUS from '../i18n/en-US.json';
import type { DateTextOptions, Text } from './date-text.ts';
import { historyLine, recurrenceText } from './recurrence-text.ts';

const today = Temporal.PlainDate.from('2026-12-24');
const us: DateTextOptions = {
  locale: 'en-US',
  timeZone: 'Europe/London',
  hour12: undefined,
  today,
};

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

const anchor = '2026-12-24';
const say = (rule: Recurrence): string => render(recurrenceText(rule, us));

describe('recurrenceText', () => {
  test('days', () => {
    expect(say({ kind: 'fixed', unit: 'day', every: 1, anchor })).toBe('Every day');
    expect(say({ kind: 'fixed', unit: 'day', every: 3, anchor })).toBe('Every 3 days');
  });

  test('weeks name their weekdays', () => {
    expect(say({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['sat'], anchor })).toBe(
      'Every Sat',
    );
    expect(say({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['thu', 'mon'], anchor })).toBe(
      'Every Mon and Thu',
    );
    expect(
      say({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon', 'wed', 'fri'], anchor }),
    ).toBe('Every Mon, Wed, and Fri');
    expect(say({ kind: 'fixed', unit: 'week', every: 2, weekdays: ['mon', 'thu'], anchor })).toBe(
      'Every 2 weeks on Mon and Thu',
    );
  });

  test('Monday to Friday is every weekday', () => {
    expect(
      say({
        kind: 'fixed',
        unit: 'week',
        every: 1,
        weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
        anchor,
      }),
    ).toBe('Every weekday');
  });

  test('months', () => {
    expect(say({ kind: 'fixed', unit: 'month', every: 1, on: { day: 15 }, anchor })).toBe(
      'Every month on the 15th',
    );
    // The ordinal as the Repeat menu says it: 1st, 2nd, 3rd, 11th to 13th, 21st, 22nd, 23rd, 31st.
    const ordinal = (day: number): string =>
      say({ kind: 'fixed', unit: 'month', every: 1, on: { day }, anchor }).replace(
        'Every month on the ',
        '',
      );
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 26, 31].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '26th',
      '31st',
    ]);
    expect(say({ kind: 'fixed', unit: 'month', every: 2, on: { last: true }, anchor })).toBe(
      'Every 2 months on the last day',
    );
    expect(
      say({ kind: 'fixed', unit: 'month', every: 1, on: { nth: 2, weekday: 'tue' }, anchor }),
    ).toBe('Every month on the second Tuesday');
    expect(
      say({ kind: 'fixed', unit: 'month', every: 1, on: { nth: -1, weekday: 'fri' }, anchor }),
    ).toBe('Every month on the last Friday');
  });

  test('years', () => {
    expect(say({ kind: 'fixed', unit: 'year', every: 1, month: 12, day: 24, anchor })).toBe(
      'Every year on Dec 24',
    );
    expect(say({ kind: 'fixed', unit: 'year', every: 2, month: 2, day: 29, anchor })).toBe(
      'Every 2 years on Feb 29',
    );
  });

  test("a time is added in the viewer's format", () => {
    expect(say({ kind: 'fixed', unit: 'day', every: 1, time: '09:00', anchor })).toBe(
      'Every day at 9:00 AM',
    );
    expect(
      render(
        recurrenceText(
          { kind: 'fixed', unit: 'week', every: 1, weekdays: ['sun'], time: '18:30', anchor },
          { ...us, hour12: false },
        ),
      ),
    ).toBe('Every Sun at 18:30');
  });

  test('after completion', () => {
    expect(say({ kind: 'afterCompletion', unit: 'week', every: 2 })).toBe(
      '2 weeks after completion',
    );
    expect(say({ kind: 'afterCompletion', unit: 'day', every: 1 })).toBe('1 day after completion');
    expect(say({ kind: 'afterCompletion', unit: 'month', every: 1, time: '08:00' })).toBe(
      '1 month after completion at 8:00 AM',
    );
  });

  test('inside a sentence it starts with a small letter', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'week', every: 1, weekdays: ['sat'], anchor };
    expect(render(recurrenceText(rule, us, 'inline'))).toBe('every Sat');
  });
});

describe('historyLine', () => {
  test('completing an occurrence names its day', () => {
    const line = historyLine(
      {
        field: 'outcome',
        value: { result: 'completed', occurrence: '2026-12-28', at: '2026-12-24T10:00:00Z' },
      },
      us,
    );
    expect(render(line)).toBe('Completed, for Mon, Dec 28');
  });

  test("an occurrence in another year says the year; a timed one is shown on its day in the viewer's zone", () => {
    expect(
      render(
        historyLine(
          {
            field: 'outcome',
            value: { result: 'completed', occurrence: '2027-01-04', at: '2026-12-24T10:00:00Z' },
          },
          us,
        ),
      ),
    ).toBe('Completed, for Mon, Jan 4, 2027');
    expect(
      render(
        historyLine(
          {
            field: 'outcome',
            value: {
              result: 'completed',
              occurrence: '2026-12-28T23:30+00:00[Europe/London]',
              at: '2026-12-24T10:00:00Z',
            },
          },
          us,
        ),
      ),
    ).toBe('Completed, for Mon, Dec 28 11:30 PM');
  });

  test('skipped and completed forever', () => {
    expect(
      render(
        historyLine(
          {
            field: 'outcome',
            value: { result: 'skipped', occurrence: null, at: '2026-12-24T10:00:00Z' },
          },
          us,
        ),
      ),
    ).toBe('Skipped');
    expect(
      render(
        historyLine(
          {
            field: 'outcome',
            value: {
              result: 'completedForever',
              occurrence: '2026-12-24',
              at: '2026-12-24T10:00:00Z',
            },
          },
          us,
        ),
      ),
    ).toBe('Completed forever');
  });

  test('setting and clearing the rule', () => {
    const rule: Recurrence = { kind: 'fixed', unit: 'week', every: 1, weekdays: ['sat'], anchor };
    expect(render(historyLine({ field: 'recurrence', value: rule }, us))).toBe(
      'Set to repeat every Sat',
    );
    expect(render(historyLine({ field: 'recurrence', value: null }, us))).toBe('Stopped repeating');
  });

  test('other changes, and values that are not an outcome or a rule, have no line', () => {
    expect(historyLine({ field: 'title', value: 'x' }, us)).toBeNull();
    expect(historyLine({ field: 'outcome', value: 'nonsense' }, us)).toBeNull();
    expect(historyLine({ field: 'outcome', value: null }, us)).toBeNull();
    expect(historyLine({ field: 'recurrence', value: 5 }, us)).toBeNull();
  });

  test('a malformed rule or outcome from the feed has no line, and never throws', () => {
    const noWeekdays = { kind: 'fixed', unit: 'week', every: 1, anchor };
    expect(historyLine({ field: 'recurrence', value: noWeekdays }, us)).toBeNull();
    expect(
      historyLine(
        { field: 'recurrence', value: { kind: 'fixed', unit: 'month', every: 1, anchor, on: {} } },
        us,
      ),
    ).toBeNull();
    const badOccurrence = { result: 'completed', occurrence: 5, at: '2026-12-24T10:00:00Z' };
    expect(historyLine({ field: 'outcome', value: badOccurrence }, us)).toBeNull();
    const badResult = { result: 'eaten', occurrence: '2026-12-28', at: '2026-12-24T10:00:00Z' };
    expect(historyLine({ field: 'outcome', value: badResult }, us)).toBeNull();
  });
});

test('the module loads before the Temporal polyfill does', async () => {
  vi.stubGlobal('Temporal', undefined);
  vi.resetModules();
  try {
    await expect(import('./recurrence-text.ts')).resolves.toBeDefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
