import type { TitlePart } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import { renderText, type DateTextOptions } from './date-text.ts';
import { keepLabel, partIcon, partLabel, savingLabel, titleRuns } from './title-parts.ts';

// 2026-11-16 is a Monday.
const o: DateTextOptions = {
  locale: 'en-GB',
  timeZone: 'Europe/London',
  hour12: false,
  today: Temporal.PlainDate.from('2026-11-16'),
};

/** Fills in a message from en-US.json as vue-i18n would. */
const t = (key: string, params: Record<string, string>): string => {
  let message: unknown = enUS;
  for (const step of key.split('.')) message = (message as Record<string, unknown>)[step];
  return (message as string).replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? '');
};

const names = {
  lists: [{ id: 'l1', title: 'Home' }],
  tags: [{ id: 't1', title: 'Phone' }],
};

const schedule = (value: string, duration: string | null = null): TitlePart => ({
  start: 0,
  end: 3,
  kind: 'schedule',
  date: { kind: 'date', value, duration },
});

describe('titleRuns', () => {
  const part = (start: number, end: number): TitlePart => ({
    ...schedule('2026-11-17'),
    start,
    end,
  });

  test('plain text is one run, and no text none', () => {
    expect(titleRuns('Call Bob', [])).toEqual([{ text: 'Call Bob', part: null }]);
    expect(titleRuns('', [])).toEqual([]);
  });

  test('parts between text, at both ends, and touching', () => {
    const [first, second, last] = [part(0, 2), part(4, 6), part(6, 8)];
    expect(titleRuns('AAbbCCDD', [first, second, last] as TitlePart[])).toEqual([
      { text: 'AA', part: first },
      { text: 'bb', part: null },
      { text: 'CC', part: second },
      { text: 'DD', part: last },
    ]);
  });

  test('spaces around a part stay in the plain runs', () => {
    expect(titleRuns('a BB c', [part(2, 4)]).map(({ text }) => text)).toEqual(['a ', 'BB', ' c']);
  });
});

describe('partLabel', () => {
  const label = (part: TitlePart, text = 'x'): string =>
    renderText(t, partLabel(text, part, names, o));

  test('a schedule reads as on its chip', () => {
    expect(label(schedule('2026-11-17'))).toBe('Tomorrow');
    expect(label(schedule('2026-11-17T15:00+00:00[Europe/London]', 'PT1H'))).toBe(
      'Tomorrow 15:00 to 16:00',
    );
  });

  test('a repeat reads as its first date and its rule, as on the chip of one picked', () => {
    const repeat = (first: string, time?: string): TitlePart => ({
      start: 0,
      end: 3,
      kind: 'schedule',
      date: {
        kind: 'recurrence',
        rule: {
          kind: 'fixed',
          unit: 'week',
          every: 1,
          weekdays: ['mon'],
          anchor: '2027-01-11',
          ...(time === undefined ? {} : { time }),
        },
        schedule: first,
      },
    });
    // "every monday starting jan 11"
    expect(label(repeat('2027-01-11'))).toBe('Mon, 11 Jan 2027 · Every Mon');
    expect(label(repeat('2026-11-23T09:00+00:00[Europe/London]', '09:00'))).toBe(
      'Mon 23 Nov 09:00 · Every Mon at 09:00',
    );
  });

  test('a deadline and a prioritize date are named', () => {
    const value = '2026-11-20';
    expect(label({ start: 0, end: 3, kind: 'deadline', value })).toBe('Deadline Friday');
    expect(label({ start: 0, end: 3, kind: 'prioritize', value })).toBe('Prioritize Friday');
  });

  test('a list and a tag have their own title, however it was typed', () => {
    expect(label({ start: 0, end: 5, kind: 'list', name: { id: 'l1' } }, '#home')).toBe('Home');
    expect(label({ start: 0, end: 6, kind: 'tag', name: { id: 't1' } }, '@phone')).toBe('Phone');
    expect(label({ start: 0, end: 6, kind: 'tag', name: { create: 'attic' } })).toBe('attic');
  });

  test('one that is gone since keeps the title typed', () => {
    expect(label({ start: 4, end: 9, kind: 'list', name: { id: 'gone' } }, 'Fix #Shed')).toBe(
      'Shed',
    );
  });
});

test("a chip's ✕ says what stays in the title", () => {
  const text = 'Call tomorrow at 3pm #Home';
  const part = { ...schedule('2026-11-17'), start: 5, end: 20 };
  expect(renderText(t, keepLabel(text, part))).toBe('Keep “tomorrow at 3pm” in the title');
});

describe('the line that says what saving a title will change', () => {
  const part = (typed: Record<string, unknown>): TitlePart =>
    ({ start: 0, end: 3, ...typed }) as TitlePart;
  const label = (typed: TitlePart, ownList = 'l0'): string =>
    renderText(t, savingLabel('x', typed, names, ownList, o));

  test('a list the task moves to, or a new one, and the one it is in', () => {
    expect(label(part({ kind: 'list', name: { id: 'l1' } }))).toBe('Move to Home');
    expect(label(part({ kind: 'list', name: { create: 'Shed' } }))).toBe('Move to new list Shed');
    expect(label(part({ kind: 'list', name: { id: 'l1' } }), 'l1')).toBe('Home');
  });

  test('the rest as on the chips of the create dialog', () => {
    expect(label(schedule('2026-11-17'))).toBe('Tomorrow');
    expect(label(part({ kind: 'deadline', value: '2026-11-17' }))).toBe('Deadline Tomorrow');
    expect(label(part({ kind: 'tag', name: { id: 't1' } }))).toBe('Phone');
  });

  test('each kind has its icon', () => {
    const kinds = ['schedule', 'deadline', 'prioritize', 'list', 'tag'] as const;
    expect(new Set(kinds.map(partIcon)).size).toBe(kinds.length);
  });
});
