import type { Me } from '@tdl/app-core';
import { DEFAULT_SETTINGS, type FilterCondition, type FilterGroup, type Id } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import {
  draftOf,
  FILTER_FIELDS,
  lengthValue,
  opsOf,
  setValue,
  type DraftCondition,
} from '../forms/filter-builder.ts';
import enUS from '../i18n/en-US.json';
import {
  conditionNote,
  dayItems,
  fieldItems,
  groupItems,
  idsText,
  lengthText,
  opItems,
  valueRows,
} from './advanced-filter-display.ts';

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };
const id = (last: number): Id => `0190a1b2-c3d4-7e5f-8a6b-${String(last).padStart(12, '0')}`;
const [HOME, WORK, PHONE, PHONE_TOO, GONE, GONE_TOO] = [1, 2, 3, 4, 5, 6].map(id) as [
  Id,
  Id,
  Id,
  Id,
  Id,
  Id,
];

const common = { color: '', icon: '', createdAt: '2026-12-15T00:00:00.000Z', ownerId: 'me' };
/** The parts of a device's state this reads. */
const state = {
  lists: new Map(
    [
      [HOME, 'Home'],
      [WORK, 'Work'],
    ].map(([key, title]) => [key, { id: key, title, editorsCanShare: false, ...common }]),
  ),
  tags: new Map(
    [
      [PHONE, 'Phone'],
      [PHONE_TOO, 'phone'],
    ].map(([key, title]) => [key, { id: key, title, ...common }]),
  ),
} as unknown as DeviceState;

/** The words of a key, as en-US.json has them. */
function words(key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], enUS);
}

const draft = (...items: FilterGroup['items']) => draftOf({ match: 'all', items });
const condition = (...items: FilterGroup['items']) => draft(...items).items[0] as DraftCondition;

describe('fields and comparisons', () => {
  test('every field has its name', () => {
    expect(fieldItems().map(({ value, key }) => [value, words(key)])).toEqual([
      ['list', 'List'],
      ['tags', 'Tags'],
      ['title', 'Title'],
      ['notes', 'Notes'],
      ['effectiveDeadline', 'Deadline or implied'],
      ['deadline', 'Own deadline'],
      ['schedule', 'Schedule'],
      ['prioritizeDate', 'Prioritize date'],
      ['createdAt', 'Date added'],
      ['completedAt', 'Date completed'],
      ['duration', 'Duration'],
      ['nextUp', 'Next up'],
      ['highPriority', 'High priority'],
      ['repeats', 'Repeats'],
    ]);
  });

  test('every comparison of every field has words', () => {
    const spoken = (field: (typeof FILTER_FIELDS)[number]) =>
      opItems(field).map(({ key }) => words(key));
    for (const field of FILTER_FIELDS) expect(opItems(field)).toHaveLength(opsOf(field).length);
    expect(spoken('list')).toEqual(['is any of', 'is none of']);
    expect(spoken('tags')).toEqual(['any of', 'all of', 'none of', 'has no tags', 'has tags']);
    expect(spoken('title')).toEqual(['contains', "doesn't contain", 'is', 'is not']);
    expect(spoken('notes')).toEqual(['contains', "doesn't contain", 'is empty', 'is not empty']);
    const days = ['is', 'is not', 'is before', 'is after', 'is on or before', 'is on or after'];
    const empty = ['is empty', 'is not empty'];
    expect(spoken('effectiveDeadline')).toEqual([
      'is overdue',
      'is today or overdue',
      'is in the next 7 days or overdue',
      ...days,
      ...empty,
    ]);
    for (const field of ['deadline', 'schedule', 'prioritizeDate', 'completedAt'] as const) {
      expect(spoken(field)).toEqual([...days, ...empty]);
    }
    expect(spoken('createdAt')).toEqual(days);
    expect(spoken('duration')).toEqual(['is at most', 'is at least', ...empty]);
    for (const field of ['nextUp', 'highPriority', 'repeats'] as const) {
      expect(spoken(field)).toEqual(['yes', 'no']);
    }
    expect(dayItems().map(({ key }) => words(key))).toEqual([
      'today',
      'days from today',
      'days ago',
      'exact date',
    ]);
  });
});

describe('groupItems', () => {
  test('names each condition and group by its place, in its group', () => {
    const home: FilterCondition = { field: 'list', op: 'any', listIds: [HOME] };
    const yes = { field: 'nextUp', op: 'yes' } as const;
    const group = draft(home, { match: 'any', items: [yes, { match: 'all', items: [yes] }] }, yes);
    const outer = groupItems(group, '');
    expect(outer.map(({ name, group }) => [name, group?.path ?? null])).toEqual([
      [{ key: 'advancedFilter.condition', params: { place: '1', of: '2' } }, null],
      [{ key: 'advancedFilter.group', params: { group: '1' } }, '1'],
      [{ key: 'advancedFilter.condition', params: { place: '2', of: '2' } }, null],
    ]);
    const inner = groupItems(outer[1]!.group!.draft, '1');
    expect(inner.map(({ name, removeLabel }) => [name, removeLabel])).toEqual([
      [
        {
          key: 'advancedFilter.conditionInGroup',
          params: { place: '1', of: '1', group: '1' },
        },
        {
          key: 'advancedFilter.removeConditionInGroup',
          params: { place: '1', of: '1', group: '1' },
        },
      ],
      [
        { key: 'advancedFilter.group', params: { group: '1.1' } },
        { key: 'advancedFilter.removeGroup', params: { group: '1.1' } },
      ],
    ]);
  });
});

describe('lists and tags', () => {
  const rows = (field: 'list' | 'tags', ids: Id[]) =>
    valueRows(state, DEFAULT_SETTINGS, me, field, ids);

  test('a row for each list, or each title of the tags, and those ticked', () => {
    expect(rows('list', [WORK]).map(({ title, ids, ticked }) => [title, ids, ticked])).toEqual([
      ['Home', [HOME], false],
      ['Work', [WORK], true],
    ]);
    expect(rows('tags', [PHONE_TOO]).map(({ ids, ticked }) => [ids, ticked])).toEqual([
      [[PHONE, PHONE_TOO], true],
    ]);
  });

  test('those that are gone have one row, which unticks them', () => {
    const [, , gone] = rows('list', [HOME, GONE]);
    expect(gone).toEqual({
      key: 'gone',
      ids: [GONE],
      title: { key: 'advancedFilter.gone.list', count: 1 },
      icon: null,
      ticked: true,
    });
    expect(rows('tags', [GONE, GONE_TOO]).at(-1)?.title).toEqual({
      key: 'advancedFilter.gone.tags',
      count: 2,
    });
    expect(rows('tags', [])).toHaveLength(1);
  });

  test('the box says those ticked, or what to choose', () => {
    expect(idsText('list', rows('list', [WORK, HOME]))).toEqual(['Home', 'Work']);
    expect(idsText('list', rows('list', [HOME, GONE]))).toEqual([
      'Home',
      { key: 'advancedFilter.gone.list', count: 1 },
    ]);
    expect(idsText('list', rows('list', []))).toEqual([{ key: 'advancedFilter.choose.list' }]);
    expect(idsText('tags', rows('tags', []))).toEqual([{ key: 'advancedFilter.choose.tags' }]);
  });
});

describe('conditionNote', () => {
  const note = (item: DraftCondition) => conditionNote(item, state);
  const list = (...listIds: Id[]) => condition({ field: 'list', op: 'any', listIds });

  test('nothing for a condition that is used', () => {
    expect(note(list(HOME))).toBeNull();
    // Those gone beside others are left out of it.
    expect(note(list(HOME, GONE))).toBeNull();
    expect(note(condition({ field: 'tags', op: 'empty' }))).toBeNull();
  });

  test('says why one is not used', () => {
    expect(note({ ...list(HOME), value: { kind: 'ids', ids: [] } })).toEqual({
      key: 'advancedFilter.notes.empty',
    });
    expect(note(list(GONE))).toEqual({ key: 'advancedFilter.notes.goneLists' });
    expect(note(condition({ field: 'tags', op: 'none', tagIds: [GONE] }))).toEqual({
      key: 'advancedFilter.notes.goneTags',
    });
    const length = draft({ field: 'duration', op: 'atMost', duration: 'PT5M' });
    const wrong = setValue(length, length.items[0]!.key, lengthValue('soon'));
    expect(note(wrong.items[0] as DraftCondition)).toEqual({ key: 'quickFilters.lengthInvalid' });
    expect(words('advancedFilter.notes.empty')).toBe("Not used until it's filled in");
  });
});

test('lengthText gives all of a length, so that what the box says is what is stored', () => {
  const minutes = (count: string) => ({ key: 'dates.minutes', params: { count } });
  expect(lengthText('PT45M')).toEqual(minutes('45'));
  expect(lengthText('PT2H')).toEqual({ key: 'dates.hours', params: { count: '2' } });
  expect(lengthText('PT1H30M')).toEqual(minutes('90'));
  expect(lengthText(null)).toBeNull();
});
