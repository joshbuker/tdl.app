import {
  DEFAULT_SETTINGS,
  defaultPresetView,
  MAX_CONDITIONS,
  MAX_FILTER_IDS,
  MAX_GROUPS,
  type BasePreset,
  type FilterCondition,
  type FilterGroup,
  type PresetView,
  type Settings,
} from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import {
  act,
  addCondition,
  addGroup,
  draftConditions,
  draftOf,
  filterOf,
  filterShown,
  focusAfterRemoving,
  followFilter,
  isDraftGroup,
  isTyping,
  lengthValue,
  offersMore,
  opsOf,
  pickerKindOf,
  problemOf,
  removeItem,
  sameFilter,
  setField,
  setMatch,
  setOp,
  setValue,
  survivorOf,
  toggleIds,
  valueKind,
  FILTER_FIELDS,
  type DraftCondition,
  type DraftGroup,
} from './filter-builder.ts';

const id = (last: string): string => `0190a1b2-c3d4-7e5f-8a6b-${last.padStart(12, '0')}`;
const [HOME, WORK, PHONE, ERRANDS] = [id('1'), id('2'), id('3'), id('4')];

const home: FilterCondition = { field: 'list', op: 'any', listIds: [HOME] };
const dueToday: FilterCondition = { field: 'effectiveDeadline', op: 'due', within: 'today' };
const phone: FilterCondition = { field: 'tags', op: 'any', tagIds: [PHONE] };
const milk: FilterCondition = { field: 'title', op: 'contains', text: 'milk' };

const all = (...items: FilterGroup['items']): FilterGroup => ({ match: 'all', items });
const any = (...items: FilterGroup['items']): FilterGroup => ({ match: 'any', items });

/** The design's example. */
const example = all(home, any(dueToday, phone));

/** The item at a path of indexes. */
function at(draft: DraftGroup, ...path: number[]): DraftCondition | DraftGroup {
  let item: DraftCondition | DraftGroup = draft;
  for (const index of path) item = (item as DraftGroup).items[index]!;
  return item;
}
const keyAt = (draft: DraftGroup, ...path: number[]): string => at(draft, ...path).key;
const conditionAt = (draft: DraftGroup, ...path: number[]) => at(draft, ...path) as DraftCondition;

/** One of every field and comparison. */
const everyCondition: FilterCondition[] = [
  home,
  { field: 'list', op: 'none', listIds: [HOME, WORK] },
  phone,
  { field: 'tags', op: 'all', tagIds: [PHONE, ERRANDS] },
  { field: 'tags', op: 'none', tagIds: [PHONE] },
  { field: 'tags', op: 'empty' },
  { field: 'tags', op: 'notEmpty' },
  ...(['contains', 'notContains', 'is', 'isNot'] as const).map((op): FilterCondition => ({
    field: 'title',
    op,
    text: 'milk',
  })),
  { field: 'notes', op: 'contains', text: 'milk' },
  { field: 'notes', op: 'notContains', text: 'milk' },
  { field: 'notes', op: 'empty' },
  { field: 'notes', op: 'notEmpty' },
  ...(['overdue', 'today', 'week'] as const).map((within): FilterCondition => ({
    field: 'effectiveDeadline',
    op: 'due',
    within,
  })),
  ...(
    [
      'effectiveDeadline',
      'deadline',
      'schedule',
      'prioritizeDate',
      'createdAt',
      'completedAt',
    ] as const
  ).flatMap((field): FilterCondition[] => [
    ...(['on', 'notOn', 'before', 'after', 'onOrBefore', 'onOrAfter'] as const).map(
      (op): FilterCondition => ({ field, op, day: { kind: 'relative', days: 3 } }),
    ),
    { field, op: 'on', day: { kind: 'relative', days: 0 } },
    { field, op: 'on', day: { kind: 'relative', days: -3 } },
    { field, op: 'on', day: { kind: 'date', date: '2026-12-31' } },
    ...(field === 'createdAt'
      ? []
      : (['empty', 'notEmpty'] as const).map((op): FilterCondition => ({ field, op }))),
  ]),
  { field: 'duration', op: 'atMost', duration: 'PT45M' },
  // As long as an hour, and kept as it is stored.
  { field: 'duration', op: 'atLeast', duration: 'PT60M' },
  { field: 'duration', op: 'empty' },
  { field: 'duration', op: 'notEmpty' },
  ...(['nextUp', 'highPriority', 'repeats'] as const).flatMap((field): FilterCondition[] => [
    { field, op: 'yes' },
    { field, op: 'no' },
  ]),
];

describe('draftOf and filterOf', () => {
  test('every field and comparison comes back as it was', () => {
    expect(filterOf(draftOf(all(...everyCondition)))).toEqual(all(...everyCondition));
  });

  test('every comparison offered is among them, so each can be stored', () => {
    const made = new Set(
      draftOf(all(...everyCondition)).items.map((item) => {
        const { field, op } = item as DraftCondition;
        return `${field} ${op}`;
      }),
    );
    const offered = FILTER_FIELDS.flatMap((field) => opsOf(field).map((op) => `${field} ${op}`));
    expect([...made].sort()).toEqual([...offered].sort());
  });

  test('groups come back at any depth', () => {
    expect(filterOf(draftOf(example))).toEqual(example);
    const deep = all(home, any(all(any(all(milk)), phone)));
    expect(filterOf(draftOf(deep))).toEqual(deep);
  });

  test('each item has a key of its own', () => {
    const draft = draftOf(example);
    const keys = [draft.key, keyAt(draft, 0), keyAt(draft, 1), keyAt(draft, 1, 0)];
    expect(new Set(keys).size).toBe(4);
  });

  test('made like another draft, items in the same places keep their keys', () => {
    const before = draftOf(example);
    const now = draftOf(all(milk, any(dueToday, phone, home), milk), before);
    expect(now.key).toBe(before.key);
    expect(keyAt(now, 0)).toBe(keyAt(before, 0));
    expect(keyAt(now, 1, 1)).toBe(keyAt(before, 1, 1));
    expect([keyAt(before, 0), keyAt(before, 1)]).not.toContain(keyAt(now, 2));
    // A group isn't the condition that was there.
    const swapped = draftOf(all(any(home), milk), before);
    expect(keyAt(swapped, 0)).not.toBe(keyAt(before, 0));
    expect(keyAt(swapped, 1)).not.toBe(keyAt(before, 1));
  });

  test('unfinished conditions, and the groups they leave empty, are left out', () => {
    const start = draftOf(all(home));
    const grown = addGroup(addCondition(start, start.key), start.key);
    expect(grown.items).toHaveLength(3);
    expect(filterOf(grown)).toEqual(all(home));
    const nothing = draftOf(all());
    expect(filterOf(nothing)).toBeNull();
    expect(filterOf(addCondition(nothing, nothing.key))).toBeNull();
    expect(filterOf(addGroup(nothing, nothing.key))).toBeNull();
  });

  test('text is stored trimmed, and only spaces are none', () => {
    const draft = draftOf(all(milk));
    const typed = (text: string) =>
      filterOf(setValue(draft, keyAt(draft, 0), { kind: 'text', text }));
    expect(typed('  oat milk ')).toEqual(all({ ...milk, text: 'oat milk' }));
    expect(typed('   ')).toBeNull();
  });
});

test("a picked day is read as its field's own dates are: only a deadline's next week is a Friday", () => {
  expect(pickerKindOf('deadline')).toBe('deadline');
  expect(pickerKindOf('effectiveDeadline')).toBe('deadline');
  for (const field of ['schedule', 'prioritizeDate', 'createdAt', 'completedAt'] as const) {
    expect(pickerKindOf(field)).toBe('prioritize');
  }
});

describe('sameFilter', () => {
  test('goes by what would be stored, not the order of properties or spaces around text', () => {
    const other = { items: [{ text: ' milk ', op: 'contains', field: 'title' }], match: 'all' };
    expect(sameFilter(all(milk), other as FilterGroup)).toBe(true);
    expect(sameFilter(all(milk), any(milk))).toBe(false);
    expect(sameFilter(null, null)).toBe(true);
    expect(sameFilter(null, all(milk))).toBe(false);
  });
});

describe('changing a draft', () => {
  test('a new condition is last in its group, unfinished; a new group holds one', () => {
    const start = draftOf(example);
    const inner = keyAt(start, 1);
    const one = addCondition(start, inner);
    expect((at(one, 1) as DraftGroup).items).toHaveLength(3);
    expect(problemOf(conditionAt(one, 1, 2))).toBe('empty');
    const two = addGroup(start, start.key);
    expect(at(two, 2)).toMatchObject({ match: 'any', items: [{ field: 'list' }] });
    // In an "any" group, one that matches all.
    expect(at(addGroup(start, inner), 1, 2)).toMatchObject({ match: 'all' });
    // The draft it came from is as it was.
    expect(start.items).toHaveLength(2);
  });

  test('removing takes a condition, or a group with all it holds', () => {
    const start = draftOf(example);
    expect(filterOf(removeItem(start, keyAt(start, 1, 0)))).toEqual(all(home, any(phone)));
    expect(filterOf(removeItem(start, keyAt(start, 1)))).toEqual(all(home));
    // A group left empty stays in the builder, not in what is stored.
    const emptied = removeItem(removeItem(start, keyAt(start, 1, 0)), keyAt(start, 1, 1));
    expect(emptied.items).toHaveLength(2);
    expect(filterOf(emptied)).toEqual(all(home));
  });

  test('All or Any of one group only', () => {
    const start = draftOf(example);
    expect(filterOf(setMatch(start, keyAt(start, 1), 'all'))).toEqual(
      all(home, all(dueToday, phone)),
    );
    expect(filterOf(setMatch(start, start.key, 'any'))).toEqual(any(home, any(dueToday, phone)));
  });

  test('another field starts the comparison and the value over', () => {
    const start = draftOf(all({ field: 'title', op: 'isNot', text: 'milk' }));
    const notes = setField(start, keyAt(start, 0), 'notes');
    expect(at(notes, 0)).toMatchObject({ op: 'contains', value: { kind: 'text', text: '' } });
    expect(filterOf(setField(start, keyAt(start, 0), 'highPriority'))).toEqual(
      all({ field: 'highPriority', op: 'yes' }),
    );
    // A date starts as today.
    expect(filterOf(setField(start, keyAt(start, 0), 'schedule'))).toEqual(
      all({ field: 'schedule', op: 'on', day: { kind: 'relative', days: 0 } }),
    );
    // The same field again changes nothing.
    expect(setField(start, keyAt(start, 0), 'title')).toEqual(start);
  });

  test('another comparison keeps a value that fits', () => {
    const op = (condition: FilterCondition, next: string) => {
      const draft = draftOf(all(condition));
      return filterOf(setOp(draft, keyAt(draft, 0), next));
    };
    expect(op(milk, 'isNot')).toEqual(all({ field: 'title', op: 'isNot', text: 'milk' }));
    expect(op(phone, 'none')).toEqual(all({ field: 'tags', op: 'none', tagIds: [PHONE] }));
    expect(op({ field: 'duration', op: 'atMost', duration: 'PT15M' }, 'atLeast')).toEqual(
      all({ field: 'duration', op: 'atLeast', duration: 'PT15M' }),
    );
    const day = { kind: 'date', date: '2026-12-31' } as const;
    expect(op({ field: 'deadline', op: 'before', day }, 'onOrAfter')).toEqual(
      all({ field: 'deadline', op: 'onOrAfter', day }),
    );
    // One that takes no value, and back.
    expect(op(phone, 'empty')).toEqual(all({ field: 'tags', op: 'empty' }));
    expect(op({ field: 'tags', op: 'empty' }, 'any')).toBeNull();
    expect(op(dueToday, 'before')).toEqual(
      all({ field: 'effectiveDeadline', op: 'before', day: { kind: 'relative', days: 0 } }),
    );
    expect(op({ field: 'effectiveDeadline', op: 'on', day }, 'week')).toEqual(
      all({ field: 'effectiveDeadline', op: 'due', within: 'week' }),
    );
  });

  test('ticking and unticking IDs together', () => {
    expect(toggleIds(['a'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(toggleIds(['a', 'b'], ['b', 'c'])).toEqual(['a']);
  });
});

describe('problemOf', () => {
  const problem = (condition: FilterCondition, value: DraftCondition['value']) => {
    const draft = draftOf(all(condition));
    return problemOf(conditionAt(setValue(draft, keyAt(draft, 0), value), 0));
  };
  const days = (count: string) =>
    problem(
      { field: 'deadline', op: 'on', day: { kind: 'relative', days: 3 } },
      { kind: 'day', day: 'ahead', count, date: null },
    );

  test('none for what can be stored', () => {
    for (const item of draftOf(all(...everyCondition)).items) {
      expect(problemOf(item as DraftCondition)).toBeNull();
    }
  });

  test('says what is missing or makes no sense', () => {
    expect(problem(home, { kind: 'ids', ids: [] })).toBe('empty');
    expect(problem(milk, { kind: 'text', text: ' ' })).toBe('empty');
    const length: FilterCondition = { field: 'duration', op: 'atMost', duration: 'PT5M' };
    expect(problem(length, lengthValue(''))).toBe('empty');
    expect(problem(length, lengthValue('soon'))).toBe('length');
    expect(problem(length, lengthValue('45m'))).toBeNull();
    expect(days('')).toBe('empty');
    expect(days('2.5')).toBe('days');
    expect(days('-1')).toBe('days');
    expect(days('4000')).toBe('days');
    expect(days(' 12 ')).toBeNull();
    expect(
      problem(
        { field: 'deadline', op: 'on', day: { kind: 'relative', days: 3 } },
        { kind: 'day', day: 'date', count: '', date: null },
      ),
    ).toBe('empty');
    const ids = Array.from({ length: MAX_FILTER_IDS + 1 }, (_, index) => id(String(index)));
    expect(problem(home, { kind: 'ids', ids })).toBe('full');
  });

  test('0 days ago is today', () => {
    const draft = draftOf(
      all({ field: 'deadline', op: 'on', day: { kind: 'relative', days: -1 } }),
    );
    const zero = setValue(draft, keyAt(draft, 0), {
      kind: 'day',
      day: 'ago',
      count: '0',
      date: null,
    });
    expect(filterOf(zero)).toEqual(
      all({ field: 'deadline', op: 'on', day: { kind: 'relative', days: 0 } }),
    );
  });
});

describe('what the builder offers', () => {
  test('+ Group while there is a level left; + Condition at any depth', () => {
    const draft = draftOf(all(any(all(any(home)))));
    const offers = (...path: number[]) => offersMore(draft, keyAt(draft, ...path));
    expect(offersMore(draft, draft.key)).toEqual({ condition: true, group: true });
    expect(offers(0)).toEqual({ condition: true, group: true });
    expect(offers(0, 0)).toEqual({ condition: true, group: false });
    // Deeper than it offers, but stored: still edited.
    expect(offers(0, 0, 0)).toEqual({ condition: true, group: false });
    const deepest = keyAt(draft, 0, 0, 0);
    expect(filterOf(setMatch(draft, deepest, 'all'))).toEqual(all(any(all(all(home)))));
  });

  test('no more than a filter can hold', () => {
    const conditions = draftOf(all(...Array.from({ length: MAX_CONDITIONS }, () => milk)));
    expect(offersMore(conditions, conditions.key)).toEqual({ condition: false, group: false });
    const groups = draftOf(all(...Array.from({ length: MAX_GROUPS - 1 }, () => any())));
    expect(offersMore(groups, groups.key)).toEqual({ condition: true, group: false });
  });
});

describe('where focus goes', () => {
  test('after removing: the next item, the previous, or the group', () => {
    const draft = draftOf(all(home, any(phone), milk));
    expect(focusAfterRemoving(draft, keyAt(draft, 0))).toBe(keyAt(draft, 1));
    expect(focusAfterRemoving(draft, keyAt(draft, 2))).toBe(keyAt(draft, 1));
    expect(focusAfterRemoving(draft, keyAt(draft, 1, 0))).toBe(keyAt(draft, 1));
    const last = draftOf(all(home));
    expect(focusAfterRemoving(last, keyAt(last, 0))).toBe(last.key);
  });

  test('when another change takes items away: the nearest one left', () => {
    const before = draftOf(all(home, any(dueToday, phone), milk));
    expect(survivorOf(before, before, keyAt(before, 1, 1))).toBe(keyAt(before, 1, 1));
    const now = draftOf(all(home), before);
    expect(survivorOf(before, now, keyAt(before, 1, 1))).toBe(keyAt(before, 0));
    const none = draftOf(all(), before);
    expect(survivorOf(before, none, keyAt(before, 1, 1))).toBe(before.key);
  });
});

describe('act', () => {
  test("adding moves focus to the new condition, or the new group's, and its field", () => {
    const start = draftOf(example);
    const one = act(start, { kind: 'addCondition', group: keyAt(start, 1) });
    expect(one.focus).toEqual({ key: keyAt(one.draft, 1, 2), field: true });
    const two = act(start, { kind: 'addGroup', group: start.key });
    expect(two.focus).toEqual({ key: keyAt(two.draft, 2, 0), field: true });
  });

  test('removing moves it to the box of what is left; the others leave it', () => {
    const start = draftOf(example);
    const removed = act(start, { kind: 'remove', key: keyAt(start, 0) });
    expect(removed.focus).toEqual({ key: keyAt(start, 1), field: false });
    expect(filterOf(removed.draft)).toEqual(all(any(dueToday, phone)));
    const key = keyAt(start, 0);
    const none = [
      act(start, { kind: 'match', group: start.key, match: 'any' }),
      act(start, { kind: 'field', key, field: 'title' }),
      act(start, { kind: 'op', key, op: 'none' }),
      act(start, { kind: 'value', key, value: { kind: 'ids', ids: [WORK] } }),
    ];
    expect(none.map(({ focus }) => focus)).toEqual([null, null, null, null]);
    expect(none.map(({ draft }) => filterOf(draft))).toEqual([
      any(home, any(dueToday, phone)),
      all(any(dueToday, phone)),
      all({ field: 'list', op: 'none', listIds: [HOME] }, any(dueToday, phone)),
      all({ field: 'list', op: 'any', listIds: [WORK] }, any(dueToday, phone)),
    ]);
  });
});

describe('isTyping', () => {
  test('only for a change in what a box holds', () => {
    const draft = draftOf(
      all(milk, { field: 'deadline', op: 'on', day: { kind: 'relative', days: 3 } }),
    );
    const [text, day] = [keyAt(draft, 0), keyAt(draft, 1)];
    expect(isTyping(draft, setValue(draft, text, { kind: 'text', text: 'oat' }))).toBe(true);
    const count = (value: 'ahead' | 'ago', typed: string) =>
      setValue(draft, day, { kind: 'day', day: value, count: typed, date: null });
    expect(isTyping(draft, count('ahead', '12'))).toBe(true);
    expect(isTyping(draft, count('ago', '3'))).toBe(false);
    expect(isTyping(draft, setOp(draft, text, 'is'))).toBe(false);
    expect(isTyping(draft, addCondition(draft, draft.key))).toBe(false);
    const length = draftOf(all({ field: 'duration', op: 'atMost', duration: 'PT5M' }));
    expect(isTyping(length, setValue(length, keyAt(length, 0), lengthValue('1h')))).toBe(true);
  });
});

function settingsWith(preset: BasePreset, view: Partial<PresetView>): Settings {
  const presets = { [preset]: { ...defaultPresetView(preset), ...view } };
  return { ...DEFAULT_SETTINGS, presets };
}
const records = {
  lists: new Map([[HOME, {}]]),
  tags: new Map([[PHONE, { title: 'Phone' }]]),
};

describe('filterShown', () => {
  const shown = (preset: BasePreset, view: Partial<PresetView>) =>
    filterShown(settingsWith(preset, view), preset, records);

  test('the advanced filter while it is on, else the quick filters that count', () => {
    expect(shown('all', { filterAdvanced: example, filterDeadline: 'today' })).toEqual(example);
    expect(shown('all', { filterLists: [HOME, 'gone'], filterDeadline: 'today' })).toEqual(
      all(home, dueToday),
    );
    expect(shown('all', { filterLists: ['gone'] })).toBeNull();
    expect(shown('all', {})).toBeNull();
    // Today starts with Next up on.
    expect(shown('today', {})).toEqual(all({ field: 'nextUp', op: 'yes' }));
  });

  test('nothing for a saved preset that is not there', () => {
    expect(filterShown(DEFAULT_SETTINGS, 'saved-gone', records)).toBeNull();
  });
});

describe('followFilter', () => {
  const draft = draftOf(example);

  test('takes a filter changed elsewhere, keeping the keys', () => {
    const now = followFilter(draft, all(home), false);
    expect(filterOf(now)).toEqual(all(home));
    expect(now.key).toBe(draft.key);
    const none = followFilter(draft, null, false);
    expect(none.items).toEqual([]);
    expect(none.key).toBe(draft.key);
  });

  test('stays while its own changes are being stored, and when nothing differs', () => {
    expect(followFilter(draft, all(home), true)).toBe(draft);
    expect(followFilter(draft, structuredClone(example), false)).toBe(draft);
    const empty = draftOf(all());
    const emptied = setMatch(empty, empty.key, 'any');
    expect(followFilter(emptied, null, false)).toBe(emptied);
  });

  test('stays while it holds something unfinished', () => {
    const condition = addCondition(draft, draft.key);
    expect(followFilter(condition, all(home), false)).toBe(condition);
    const group = removeItem(removeItem(draft, keyAt(draft, 1, 0)), keyAt(draft, 1, 1));
    expect(followFilter(group, all(milk), false)).toBe(group);
  });
});

test('draftConditions counts unfinished ones too, in every group', () => {
  const draft = draftOf(example);
  expect(draftConditions(addGroup(draft, draft.key))).toBe(4);
  expect(isDraftGroup(at(draft, 1))).toBe(true);
  expect(valueKind('title', 'is')).toBe('text');
});
