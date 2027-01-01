import { parseDateValue, type DateValue } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import type { DateTextOptions } from './date-text.ts';
import { dayHeading, rowDateLines } from './row-dates.ts';
import type { TaskRow } from './task-display.ts';

const o: DateTextOptions = {
  locale: 'en-GB',
  timeZone: 'UTC',
  hour12: false,
  today: Temporal.PlainDate.from('2026-12-15'),
};
const value = (text: string): DateValue => parseDateValue(text) as DateValue;
const row = (extra: Partial<TaskRow>): TaskRow => ({
  id: 't',
  title: 'T',
  completed: false,
  completedAt: null,
  nextUp: true,
  schedule: null,
  deadline: null,
  highPriority: false,
  subtasks: null,
  repeats: false,
  list: null,
  tags: [],
  idealAfter: null,
  hasNotes: false,
  blocks: 0,
  ...extra,
});

describe('rowDateLines', () => {
  test('a plan reads relative to today, with its end when it has a duration', () => {
    const lines = rowDateLines(
      row({
        schedule: {
          value: value('2026-12-15T15:00+00:00[UTC]'),
          duration: Temporal.Duration.from('PT2H'),
          missed: false,
        },
      }),
      o,
    );
    expect(lines.schedule).toEqual({
      key: 'dates.todayAtTo',
      params: { start: '15:00', end: '17:00' },
    });
    expect(lines.duration).toBeNull();
  });

  test("a missed plan is its date, not 'overdue'", () => {
    const lines = rowDateLines(
      row({ schedule: { value: value('2026-12-10'), duration: null, missed: true } }),
      o,
    );
    expect(lines.schedule).toEqual({ text: 'Thu 10 Dec' });
    expect(lines.deadline).toBeNull();
  });

  test('a date-only plan shows its duration on its own', () => {
    const lines = rowDateLines(
      row({
        schedule: {
          value: value('2026-12-16'),
          duration: Temporal.Duration.from('P2D'),
          missed: false,
        },
      }),
      o,
    );
    expect(lines.duration).toEqual({ key: 'dates.days', params: { count: '2' } });
  });

  test('deadlines say Deadline, Overdue and implied', () => {
    const key = (implied: boolean, overdue: boolean): string | undefined =>
      rowDateLines(
        row({ deadline: { value: value('2026-12-14'), implied, overdue, asDeadline: false } }),
        o,
      ).deadline?.labelKey;
    expect(key(false, false)).toBe('list.deadline');
    expect(key(true, false)).toBe('list.deadlineImplied');
    expect(key(false, true)).toBe('list.overdue');
    expect(key(true, true)).toBe('list.overdueImplied');
  });
});

describe('dayHeading', () => {
  test('a relative label, and the full date for screen readers', () => {
    expect(dayHeading(Temporal.PlainDate.from('2026-12-16'), o)).toEqual({
      label: { key: 'dates.tomorrow' },
      full: 'Wednesday, 16 December 2026',
    });
  });
});
