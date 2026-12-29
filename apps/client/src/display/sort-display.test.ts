import {
  DEFAULT_SETTINGS,
  defaultPresetView,
  SORT_KEYS,
  type PresetId,
  type Settings,
  type Sort,
  type SortKey,
} from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import {
  controlAfter,
  firstControl,
  sortMenuView,
  sortSummary,
  type SortControl,
} from './sort-display.ts';

const asc = (by: SortKey): Sort => ({ by, direction: 'asc' });
const desc = (by: SortKey): Sort => ({ by, direction: 'desc' });

function settingsWith(sorts: Sort[], preset: PresetId = 'all'): Settings {
  return { ...DEFAULT_SETTINGS, presets: { [preset]: { ...defaultPresetView(preset), sorts } } };
}

const view = (...sorts: Sort[]) => sortMenuView(settingsWith(sorts), 'all');

describe('sortMenuView', () => {
  test('with no sorts, says what the order is and offers them all, in order', () => {
    const { rows, emptyText, unused } = view();
    expect(rows).toEqual([]);
    expect(emptyText).toEqual({ key: 'sorts.asAdded' });
    expect(unused.map((sort) => sort.by)).toEqual(SORT_KEYS);
  });

  test('Upcoming has an order of its own', () => {
    const { emptyText } = sortMenuView(DEFAULT_SETTINGS, 'upcoming');
    expect(emptyText).toEqual({ key: 'sorts.byDayThenTime' });
  });

  test('one sort has nowhere to move, and is no longer offered', () => {
    const { rows, unused } = view(asc('title'));
    expect(rows).toEqual([
      {
        by: 'title',
        label: { key: 'sorts.names.title' },
        direction: { key: 'sorts.directions.aToZ' },
        canMoveUp: false,
        canMoveDown: false,
      },
    ]);
    expect(unused.map((sort) => sort.by)).toEqual(SORT_KEYS.filter((by) => by !== 'title'));
  });

  test("Today's three: the first can't move up, nor the last down", () => {
    const { rows } = sortMenuView(DEFAULT_SETTINGS, 'today');
    expect(rows.map(({ by, canMoveUp, canMoveDown }) => [by, canMoveUp, canMoveDown])).toEqual([
      ['highPriority', false, true],
      ['effectiveDeadline', true, true],
      ['blocksTotal', true, false],
    ]);
  });
});

describe('the words', () => {
  const { names, directions } = enUS.sorts;
  const said = (sort: Sort) => {
    const key = view(sort).rows[0]?.direction?.key.replace('sorts.directions.', '');
    return key === undefined ? null : directions[key as keyof typeof directions];
  };

  test('each sort has the name in the design', () => {
    expect(SORT_KEYS.map((by) => names[by])).toEqual([
      'Dependency order',
      'High priority',
      'Deadline or implied',
      'Blocks directly',
      'Blocks in total',
      'Title',
      'Schedule',
      'Own deadline',
      'Prioritize date',
      'Date added',
      'Date completed',
    ]);
  });

  test.each<[SortKey, string, string]>([
    ['highPriority', 'Flagged last', 'Flagged first'],
    ['effectiveDeadline', 'Earliest first', 'Latest first'],
    ['blocksDirectly', 'Fewest first', 'Most first'],
    ['blocksTotal', 'Fewest first', 'Most first'],
    ['title', 'A to Z', 'Z to A'],
    ['schedule', 'Earliest first', 'Latest first'],
    ['deadline', 'Earliest first', 'Latest first'],
    ['prioritizeDate', 'Earliest first', 'Latest first'],
    ['createdAt', 'Oldest first', 'Newest first'],
    ['completedAt', 'Oldest first', 'Newest first'],
  ])('%s: %s, or %s', (by, ascending, descending) => {
    expect(said(asc(by))).toBe(ascending);
    expect(said(desc(by))).toBe(descending);
  });

  test('dependency order has no direction', () => {
    expect(said(asc('dependency'))).toBeNull();
  });
});

describe('sortSummary', () => {
  test('the first sort and how many follow, or null with none', () => {
    expect(sortSummary(DEFAULT_SETTINGS, 'all')).toBeNull();
    expect(sortSummary(settingsWith([asc('title')]), 'all')).toEqual({
      first: { key: 'sorts.names.title' },
      more: 0,
    });
    expect(sortSummary(DEFAULT_SETTINGS, 'today')).toEqual({
      first: { key: 'sorts.names.highPriority' },
      more: 2,
    });
  });
});

describe('where focus goes', () => {
  const at = (by: SortKey, kind: SortControl['kind']): SortControl => ({ by, kind });
  const [a, b, c] = [asc('title'), asc('deadline'), asc('schedule')] as const;

  test('opening: the first sort, or with none the first offered', () => {
    expect(firstControl(view(a, b))).toEqual(at('title', 'turn'));
    expect(firstControl(view(asc('dependency'), b))).toEqual(at('dependency', 'down'));
    expect(firstControl(view())).toEqual(at('dependency', 'add'));
  });

  test('a sort that moved keeps it, on the same button, or at an end on the other one', () => {
    expect(controlAfter(view(a, b, c), view(a, c, b), at('schedule', 'up'))).toEqual(
      at('schedule', 'up'),
    );
    expect(controlAfter(view(a, b), view(b, a), at('deadline', 'up'))).toEqual(
      at('deadline', 'down'),
    );
    expect(controlAfter(view(a, b), view(b, a), at('title', 'down'))).toEqual(at('title', 'up'));
  });

  test('one removed gives it to the one now in its place, on its first button', () => {
    expect(controlAfter(view(a, b, c), view(a, c), at('deadline', 'remove'))).toEqual(
      at('schedule', 'turn'),
    );
    expect(controlAfter(view(a, b), view(a), at('deadline', 'remove'))).toEqual(
      at('title', 'turn'),
    );
    expect(controlAfter(view(a), view(), at('title', 'remove'))).toEqual(at('dependency', 'add'));
  });

  test('one added takes it', () => {
    expect(controlAfter(view(a), view(a, b), at('deadline', 'add'))).toEqual(
      at('deadline', 'turn'),
    );
    expect(controlAfter(view(), view(asc('dependency')), at('dependency', 'add'))).toEqual(
      at('dependency', 'remove'),
    );
  });
});
