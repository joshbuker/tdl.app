import { expect, test } from 'vitest';
import type { DateTextOptions } from '../date-text.ts';
import { byDay } from './days.ts';
import type { ActivityEntry } from './entries.ts';
import { english } from './test-devices.ts';

const london: DateTextOptions = {
  locale: 'en-US',
  timeZone: 'Europe/London',
  hour12: undefined,
  today: Temporal.PlainDate.from('2026-12-07'),
};

const entry = (at: string): ActivityEntry => ({
  id: at,
  at: new Date(at),
  authorId: 'alice',
  mine: true,
  deviceId: null,
  line: { label: { key: 'history.createTask' } },
  flag: null,
  kept: null,
  notes: null,
});

const days = (o: DateTextOptions, ...at: string[]) =>
  byDay(at.map(entry), o).map(({ day, entries }) => [english(day), entries.map((e) => e.id)]);

test('today, yesterday, then the date, with the year when it is another one', () => {
  expect(
    days(
      london,
      '2026-12-07T14:12:00Z',
      '2026-12-07T09:30:00Z',
      '2026-12-06T18:20:00Z',
      '2026-12-05T10:00:00Z',
      '2025-12-06T10:00:00Z',
    ),
  ).toEqual([
    ['Today', ['2026-12-07T14:12:00Z', '2026-12-07T09:30:00Z']],
    ['Yesterday', ['2026-12-06T18:20:00Z']],
    ['Sat, Dec 5', ['2026-12-05T10:00:00Z']],
    ['Sat, Dec 6, 2025', ['2025-12-06T10:00:00Z']],
  ]);
});

test("a change late in the evening is under its day in the account's zone (Review Focus 4)", () => {
  const late = '2026-12-06T23:30:00Z';
  expect(days(london, late)).toEqual([['Yesterday', [late]]]);
  expect(days({ ...london, timeZone: 'Europe/Paris' }, late)).toEqual([['Today', [late]]]);
});

test('a change from a clock that is ahead is under its date', () => {
  expect(days(london, '2026-12-08T10:00:00Z')).toEqual([['Tue, Dec 8', ['2026-12-08T10:00:00Z']]]);
});

test('each day has its date, which stays the same as entries are added', () => {
  const dates = (...at: string[]) => byDay(at.map(entry), london).map(({ date }) => String(date));
  const before = ['2026-12-06T18:20:00Z', '2026-12-05T10:00:00Z'];
  expect(dates(...before)).toEqual(['2026-12-06', '2026-12-05']);
  expect(dates('2026-12-07T09:30:00Z', '2026-12-06T21:00:00Z', ...before)).toEqual([
    '2026-12-07',
    '2026-12-06',
    '2026-12-05',
  ]);
});

test('no entries, no days', () => {
  expect(byDay([], london)).toEqual([]);
});
