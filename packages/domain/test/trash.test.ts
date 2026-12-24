import { describe, expect, test } from 'vitest';
import type { AccessData } from '../src/access/resolver.ts';
import { canRestore, canTrashList, daysLeft, TRASH_DAYS, trashGroups, withTrashedAsCompleted } from '../src/trash.ts';
import { grant, list, task } from './fixtures.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('daysLeft', () => {
  const now = Temporal.Instant.from('2026-12-24T12:00:00Z');
  const ago = (ms: number): string => Temporal.Instant.fromEpochMilliseconds(now.epochMilliseconds - ms).toString();

  test('counts whole days left of the 30, rounded up', () => {
    expect(TRASH_DAYS).toBe(30);
    expect(daysLeft(ago(29 * DAY + HOUR), now)).toBe(1);
    expect(daysLeft(ago(0), now)).toBe(30);
    expect(daysLeft(ago(HOUR), now)).toBe(30);
    expect(daysLeft(ago(DAY), now)).toBe(29);
  });

  test('never more than 30, when trashed after `now` (a clock read to the minute, or behind)', () => {
    expect(daysLeft(ago(-40_000), now)).toBe(30);
    expect(daysLeft(ago(-2 * DAY), now)).toBe(30);
  });

  test('is 0 once 30 days have passed, never negative', () => {
    expect(daysLeft(ago(30 * DAY), now)).toBe(0);
    expect(daysLeft(ago(40 * DAY), now)).toBe(0);
  });
});

describe('trashGroups', () => {
  // Thursday 24 December 2026, 10:00 in London.
  const now = Temporal.Instant.from('2026-12-24T10:00:00Z');
  const item = (id: string, at: string) => ({ id, trashed: { at, by: 'alice' } });

  test('groups by the day trashed in the zone, newest first in each group', () => {
    const items = [
      item('mon', '2026-12-21T09:00:00Z'),
      item('today-early', '2026-12-24T00:30:00Z'),
      item('today-late', '2026-12-24T09:00:00Z'),
      item('last-week', '2026-12-18T09:00:00Z'),
      item('wed', '2026-12-23T09:00:00Z'),
    ];
    const groups = trashGroups(items, now, 'Europe/London', 1);
    expect(groups.today.map((i) => i.id)).toEqual(['today-late', 'today-early']);
    expect(groups.thisWeek.map((i) => i.id)).toEqual(['wed', 'mon']);
    expect(groups.earlier.map((i) => i.id)).toEqual(['last-week']);
  });

  test("the week starts on the weekStart day, and today is the account's zone's", () => {
    // 23:30 on the 23rd in London is already the 24th in Tokyo.
    const late = item('late', '2026-12-23T23:30:00Z');
    expect(trashGroups([late], now, 'Europe/London', 1).thisWeek).toEqual([late]);
    expect(trashGroups([late], now, 'Asia/Tokyo', 1).today).toEqual([late]);
    // With weeks starting on Wednesday, Monday the 21st is last week.
    const mon = item('mon', '2026-12-21T09:00:00Z');
    expect(trashGroups([mon], now, 'Europe/London', 3).earlier).toEqual([mon]);
    expect(trashGroups([mon], now, 'Europe/London', 7).thisWeek).toEqual([mon]);
  });
});

describe('canRestore', () => {
  const access: AccessData = {
    lists: new Map([['House', list('House', 'alice')]]),
    tasks: new Map([['Paint fence', task('Paint fence', { listId: 'House' })]]),
    grants: [grant('bob', 'list', 'House', 'editor'), grant('carol', 'task', 'Paint fence', 'editor'), grant('dave', 'list', 'House', 'viewer')],
  };

  test('a task: whoever may delete it (the owner, or an editor via the list)', () => {
    const paint = { type: 'task', id: 'Paint fence', listTrashed: false } as const;
    expect(canRestore(access, 'alice', paint)).toBe(true);
    expect(canRestore(access, 'bob', paint)).toBe(true);
    expect(canRestore(access, 'carol', paint)).toBe(false);
    expect(canRestore(access, 'dave', paint)).toBe(false);
  });

  test('a list, or a task in a trashed list (restoring it restores the list): only the owner', () => {
    const house = { type: 'list', id: 'House' } as const;
    const paint = { type: 'task', id: 'Paint fence', listTrashed: true } as const;
    expect(canRestore(access, 'alice', house)).toBe(true);
    expect(canRestore(access, 'bob', house)).toBe(false);
    expect(canRestore(access, 'alice', paint)).toBe(true);
    expect(canRestore(access, 'bob', paint)).toBe(false);
    expect(canTrashList(access, 'alice', 'House')).toBe(true);
    expect(canTrashList(access, 'bob', 'House')).toBe(false);
    expect(canTrashList(access, 'alice', 'Missing')).toBe(false);
  });
});

describe('withTrashedAsCompleted', () => {
  test('adds trashed tasks as completed; already completed ones keep their time', () => {
    const tasks = withTrashedAsCompleted([task('a')], [task('b'), task('c', { completedAt: '2026-01-01T00:00:00Z' })]);
    expect(tasks.map((t) => [t.id, t.completedAt !== null])).toEqual([
      ['a', false],
      ['b', true],
      ['c', true],
    ]);
    expect(tasks[2]?.completedAt).toBe('2026-01-01T00:00:00Z');
  });
});
