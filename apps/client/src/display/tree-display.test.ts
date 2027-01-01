import type { Me } from '@tdl/app-core';
import {
  DEFAULT_PRESET_VIEW,
  DEFAULT_SETTINGS,
  defaultPresetView,
  listPresetId,
  tagPresetId,
  type CreatedTask,
  type Id,
  type PresetId,
  type Settings,
  type TreeDirection,
  type TreePlace,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { createI18n } from 'vue-i18n';
import enUS from '../i18n/en-US.json';
import type { DateTextOptions } from './date-text.ts';
import { presetPageView } from './preset-display.ts';
import {
  focusAfterChange,
  movedFocus,
  pressedBranch,
  rowForKey,
  rowPlaces,
  rowsInSight,
  rowToDrawAround,
  rowToHold,
  rowWhereNoneIsDrawn,
  sameOrder,
  samePlace,
  scrolledBy,
  scrollLost,
  treePageView,
  treeRowName,
  type DrawnRow,
  type PlacedRow,
  type RowPosition,
  type TreePageView,
  type TreeRowView,
} from './tree-display.ts';

const ctx = {
  timeZone: 'UTC',
  now: Temporal.Instant.from('2026-12-31T12:00:00Z'),
  tagOrder: [] as Id[],
};

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };

/** A device with these lists; the user's default list is there once the first sync is done. */
function deviceWith(lists: readonly string[] = ['inbox']): DeviceState {
  return {
    lists: new Map(
      lists.map((id) => [
        id,
        {
          id,
          title: id,
          ownerId: me.userId,
          color: '',
          icon: '',
          editorsCanShare: false,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ]),
    ),
    tasks: new Map(),
    links: new Map(),
    subtasks: new Map(),
    tags: new Map(),
    taggings: new Map(),
    deletedTagTitles: new Map(),
    grants: new Map(),
    settings: new Map(),
    trash: {
      tasks: new Map(),
      lists: new Map(),
      links: new Map(),
      subtasks: new Map(),
      taggings: new Map(),
      listMarks: new Map(),
    },
  };
}

/** Adds tasks in the order they were made, each with its title as its ID. */
function addTasks(
  state: DeviceState,
  titles: readonly string[],
  fields: Partial<CreatedTask> = {},
): void {
  for (const title of titles) {
    state.tasks.set(title, {
      id: title,
      listId: 'inbox',
      title,
      notes: '',
      completedAt: null,
      schedule: null,
      duration: null,
      deadline: null,
      prioritizeDate: null,
      recurrence: null,
      occurrence: null,
      outcome: null,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, state.tasks.size)).toISOString(),
      ...fields,
    });
  }
}

/** Links each task to the next: the first is done first. */
function chain(state: DeviceState, ...titles: string[]): void {
  titles.slice(1).forEach((after, i) => {
    const before = titles[i] as string;
    const id = `${before}->${after}`;
    state.links.set(id, {
      id,
      prerequisiteId: before,
      postrequisiteId: after,
      kind: 'hard',
      reason: '',
      createdAt: '2026-01-01T00:00:00Z',
    });
  });
}

const page = (
  state: DeviceState,
  preset: PresetId = 'all',
  places: readonly TreePlace[] = [],
  settings: Settings = DEFAULT_SETTINGS,
  direction: TreeDirection = 'after',
): TreePageView => treePageView(state, me, settings, preset, ctx, { direction, places });

const keys = (view: TreePageView): string[] => [...view.rows.keys()];

function rowAt(view: TreePageView, key: string): TreeRowView {
  const row = view.rows.get(key);
  if (row === undefined) throw new Error(`no row ${key}`);
  return row;
}

/** The wireframe's example: the tag "Moving house", on every task but "Sand fence" and "Sell sofa". */
function movingHouse() {
  const state = deviceWith(['inbox', 'House', 'Admin', 'Selling']);
  addTasks(state, ['Buy paint', 'Sand fence'], { listId: 'House' });
  addTasks(state, ['Fix gate latch', 'Paint fence'], { listId: 'House' });
  addTasks(state, ['Declutter living room'], { listId: 'Selling' });
  addTasks(state, ['Renew passport'], { listId: 'Admin' });
  addTasks(state, ['Sell sofa', 'Book movers'], { listId: 'Selling' });
  const afterFence = ['Take photos', 'List house', 'Show house', 'Sell house'];
  const afterDeclutter = ['Box 1', 'Box 2', 'Box 3', 'Box 4', 'Box 5', 'Box 6'];
  addTasks(state, [...afterFence, ...afterDeclutter], { listId: 'Selling' });
  chain(state, 'Buy paint', 'Sand fence', 'Paint fence', ...afterFence);
  chain(state, 'Fix gate latch', 'Paint fence');
  chain(state, 'Sell sofa', 'Book movers');
  for (const box of afterDeclutter) chain(state, 'Declutter living room', box);

  const tag = { id: 'moving', ownerId: me.userId, title: 'Moving house', color: '', icon: '' };
  state.tags.set(tag.id, { ...tag, createdAt: '2026-01-01T00:00:00Z' });
  for (const taskId of state.tasks.keys()) {
    if (taskId === 'Sand fence' || taskId === 'Sell sofa') continue;
    state.taggings.set(taskId, { id: taskId, taskId, tagId: tag.id });
  }
  return page(state, tagPresetId('moving'), [
    ['Buy paint'],
    ['Buy paint', 'Sand fence'],
    ['Fix gate latch'],
  ]);
}

describe('treePageView', () => {
  test("the wireframe's example: nodes, with a stand-in where a branch is folded, and the open ones", () => {
    const view = movingHouse();
    const throughSanding = 'Buy paint/Sand fence/Paint fence';
    const folded = (key: string) => ({ key, children: [{ key: `${key}/` }] });
    expect(view.nodes).toEqual([
      {
        key: 'Buy paint',
        children: [{ key: 'Buy paint/Sand fence', children: [folded(throughSanding)] }],
      },
      { key: 'Fix gate latch', children: [folded('Fix gate latch/Paint fence')] },
      folded('Declutter living room'),
      { key: 'Renew passport' },
      { key: 'Book movers' },
    ]);
    expect(view.expanded).toEqual(['Buy paint', 'Buy paint/Sand fence', 'Fix gate latch']);
    expect(view.limited).toBe(false);
    expect(view.nothingNested).toBe(false);
    expect(view.empty).toBeNull();
    expect([view.title, view.content]).toEqual(['Moving house', 'found']);
  });

  test("the wireframe's example: what its rows show", () => {
    const view = movingHouse();
    const shown = [...view.rows.values()].map(({ task, row, dimmed }) => [
      task.title,
      task.nextUp,
      task.list?.title,
      dimmed,
      row.inside,
      row.openPrerequisites,
    ]);
    expect(shown).toEqual([
      ['Buy paint', true, 'House', false, 0, 0],
      ['Sand fence', false, 'House', true, 0, 0],
      ['Paint fence', false, 'House', false, 4, 0],
      ['Fix gate latch', true, 'House', false, 0, 0],
      ['Paint fence', false, 'House', false, 4, 0],
      ['Declutter living room', true, 'Selling', false, 6, 0],
      ['Renew passport', true, 'Admin', false, 0, 0],
      ['Book movers', false, 'Selling', false, 0, 1],
    ]);
  });

  test('a repeated task has a row and a key for each place, which says where else it is', () => {
    const view = movingHouse();
    const places = ['Buy paint/Sand fence/Paint fence', 'Fix gate latch/Paint fence'];
    expect(keys(view).filter((key) => key.endsWith('/Paint fence'))).toEqual(places);
    const [first, second] = places.map((key) => rowAt(view, key)) as [TreeRowView, TreeRowView];
    expect([first.key, second.key]).toEqual(places);
    const sand = { id: 'Sand fence', title: 'Sand fence' };
    const gate = { id: 'Fix gate latch', title: 'Fix gate latch' };
    expect([first.under, first.elsewhere]).toEqual([sand, [gate]]);
    expect([second.under, second.elsewhere]).toEqual([gate, [sand]]);
    expect(rowAt(view, 'Fix gate latch').under).toBeNull();
  });

  test('the rows in order, and what is above each task, for moving focus', () => {
    const view = movingHouse();
    expect(view.order.map(({ key }) => key)).toEqual(keys(view));
    expect(view.order[2]).toEqual({
      key: 'Buy paint/Sand fence/Paint fence',
      taskId: 'Paint fence',
    });
    expect(view.parents.get('Paint fence')).toEqual(['Sand fence', 'Fix gate latch']);
    // Folded away, and still known to be there.
    expect(view.parents.get('Box 1')).toEqual(['Declutter living room']);
  });

  test('rows name their lists when the tasks held span several, connecting and folded ones included', () => {
    const state = deviceWith(['inbox', 'House']);
    addTasks(state, ['Buy paint', 'Paint fence']);
    addTasks(state, ['Sand fence'], { listId: 'House' });
    const listsOf = (view: TreePageView) =>
      [...view.rows.values()].map((row) => row.task.list?.title ?? null);
    const inbox = listPresetId('inbox');
    expect(listsOf(page(state, inbox))).toEqual([null, null]);
    chain(state, 'Buy paint', 'Sand fence', 'Paint fence');
    expect(listsOf(page(state, inbox))).toEqual(['inbox']);
  });

  test('reversed, each task is above what it waits on', () => {
    const state = deviceWith();
    addTasks(state, ['A', 'B']);
    chain(state, 'A', 'B');
    expect(keys(page(state, 'all', [['B']], DEFAULT_SETTINGS, 'before'))).toEqual(['B', 'B/A']);
  });

  test('the setting opens a repeated task everywhere at once', () => {
    const state = deviceWith();
    addTasks(state, ['A', 'B', 'C', 'D']);
    chain(state, 'A', 'C', 'D');
    chain(state, 'B', 'C');
    const places = [['A'], ['B'], ['A', 'C']];
    expect(page(state, 'all', places).expanded).toEqual(['A', 'A/C', 'B']);
    const everywhere = { ...DEFAULT_SETTINGS, expandEverywhere: true };
    expect(page(state, 'all', places, everywhere).expanded).toEqual(['A', 'A/C', 'B', 'B/C']);
  });

  test("a loop's task is marked", () => {
    const state = deviceWith();
    addTasks(state, ['A', 'B', 'C']);
    chain(state, 'A', 'B', 'A');
    const view = page(state);
    expect([...view.rows.values()].map(({ key, inLoop }) => [key, inLoop])).toEqual([
      ['A', true],
      ['B', true],
      ['C', false],
    ]);
  });

  test('a task of Upcoming that is there by its deadline says so, and there are no days', () => {
    const state = deviceWith();
    addTasks(state, ['Due'], { deadline: '2027-01-02' });
    addTasks(state, ['Planned'], { deadline: '2027-01-05', schedule: '2027-01-03' });
    const view = page(state, 'upcoming');
    expect([...view.rows.values()].map((row) => row.task.deadline?.asDeadline)).toEqual([
      true,
      false,
    ]);
    expect(view).not.toHaveProperty('days');
  });

  test('nothing is nested when there are tasks and none is under another, folded or not', () => {
    const state = deviceWith();
    expect(page(state).nothingNested).toBe(false);
    addTasks(state, ['A', 'B']);
    expect(page(state).nothingNested).toBe(true);
    chain(state, 'A', 'B');
    expect(page(state).nothingNested).toBe(false);
  });

  test('tasks in a loop wait on each other, so nothing is not nested, though both are roots', () => {
    const state = deviceWith();
    addTasks(state, ['A', 'B', 'C']);
    chain(state, 'A', 'B', 'A');
    const view = page(state);
    expect([view.parents.size, view.nothingNested]).toEqual([0, false]);
  });

  test('says when too many branches are open', () => {
    const state = deviceWith();
    const many = Array.from({ length: 5001 }, (_, i) => `t${String(i)}`);
    addTasks(state, ['A', ...many]);
    for (const title of many) chain(state, 'A', title);
    const view = page(state, 'all', [['A']]);
    expect([view.limited, view.expanded, keys(view)]).toEqual([true, [], ['A']]);
  });

  test('tasks all blocked from outside the preset, with Next up on, are hidden by a filter', () => {
    const state = deviceWith();
    addTasks(state, ['Buy paint']);
    addTasks(state, ['Paint fence'], { schedule: '2026-12-31' });
    chain(state, 'Buy paint', 'Paint fence');
    expect(defaultPresetView('today').showBlocked).toBe(false);
    const view = page(state, 'today');
    expect(view.empty).toEqual({ kind: 'filtered', hiddenCount: 1 });
    expect([view.nodes, view.order, view.nothingNested]).toEqual([[], [], false]);
  });

  test("with no tasks, loading or not found, the page says what List's does", () => {
    const beforeSync = deviceWith([]);
    const gone = listPresetId('gone');
    const cases: [DeviceState, PresetId, TreePageView['content'], object | null][] = [
      [deviceWith(), 'inbox', 'found', { kind: 'nothing', messageKey: 'empty.inbox' }],
      [beforeSync, 'all', 'loading', null],
      [beforeSync, gone, 'loading', null],
      [deviceWith(), gone, 'not-found', null],
    ];
    for (const [state, preset, content, empty] of cases) {
      const view = page(state, preset);
      expect([view.content, view.empty, view.rows.size]).toEqual([content, empty, 0]);
      const list = presetPageView(state, me, DEFAULT_SETTINGS, preset, ctx);
      // All that both pages have.
      const { titleKey, title, empty: why, addToListId, sharedBy, notFoundKey } = list;
      expect(view).toMatchObject({
        titleKey,
        title,
        empty: why,
        addToListId,
        sharedBy,
        notFoundKey,
        content: list.content,
      });
    }
  });

  test('a task reads the same as on List', () => {
    const state = deviceWith(['inbox', 'House']);
    addTasks(state, ['Buy paint'], { deadline: '2027-01-09', notes: 'White', listId: 'House' });
    addTasks(state, ['Paint fence'], { schedule: '2026-12-31', duration: 'P2D' });
    const list = presetPageView(state, me, DEFAULT_SETTINGS, 'all', ctx);
    expect([...page(state).rows.values()].map((row) => row.task)).toEqual(list.rows);
  });
});

describe('treeRowName', () => {
  const options: DateTextOptions = {
    locale: 'en-US',
    timeZone: 'UTC',
    hour12: undefined,
    today: Temporal.PlainDate.from('2026-12-31'),
  };
  const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });
  const name = (view: TreeRowView, direction: TreeDirection = 'after') =>
    treeRowName(view, direction, options, i18n.global.t);

  const fence = (): TreeRowView => {
    const state = deviceWith(['inbox', 'House']);
    addTasks(state, ['Sand fence', 'Fix gate latch'], { listId: 'House' });
    addTasks(state, ['Paint fence'], { listId: 'House', deadline: '2099-01-09' });
    addTasks(state, ['A', 'B', 'C', 'D']);
    chain(state, 'Sand fence', 'Paint fence', 'A', 'B', 'C', 'D');
    chain(state, 'Fix gate latch', 'Paint fence');
    return rowAt(page(state, 'all', [['Sand fence']]), 'Sand fence/Paint fence');
  };

  test('has what the row shows, in order', () => {
    expect(name(fence())).toBe(
      'Paint fence, waiting, 4 after, Deadline Fri, Jan 9, 2099, House, also under Fix gate latch',
    );
  });

  test('has every part there can be', () => {
    const view = fence();
    const day = (date: string) => ({ kind: 'date' as const, date: Temporal.PlainDate.from(date) });
    const full: TreeRowView = {
      ...view,
      dimmed: true,
      inLoop: true,
      elsewhere: ['Fix gate latch', 'Buy paint', 'Borrow ladder'].map((id) => ({ id, title: id })),
      row: { ...view.row, openPrerequisites: 2, alsoRoot: true },
      task: {
        ...view.task,
        schedule: {
          value: day('2027-01-01'),
          duration: Temporal.Duration.from('P2D'),
          missed: false,
        },
        deadline: { value: day('2026-12-30'), implied: false, overdue: true, asDeadline: false },
        repeats: true,
        idealAfter: { title: 'Mow lawn', more: 1 },
      },
    };
    expect(name(full, 'before').split(', ')).toEqual([
      'Paint fence',
      'waiting',
      '4 before',
      '2 open prerequisites',
      'In a loop',
      'Scheduled Tomorrow',
      'Lasts 2 days',
      'Overdue: Yesterday',
      'Repeats',
      'Ideally after Mow lawn and 1 more',
      'House',
      'outside the filter',
      'also under Fix gate latch and 2 more',
      'also at the top level',
    ]);
  });

  test('a plain row has its title and whether it can be done now', () => {
    const state = deviceWith();
    addTasks(state, ['Done'], { completedAt: '2026-12-31T09:00:00Z' });
    addTasks(state, ['Buy paint', 'Mow lawn', 'Sell mower']);
    chain(state, 'Mow lawn', 'Sell mower');
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      presets: { all: { ...DEFAULT_PRESET_VIEW, showCompleted: true } },
    };
    const view = page(state, 'all', [['Mow lawn']], settings);
    expect([...view.rows.values()].map((row) => name(row))).toEqual([
      'Buy paint, next up',
      'Mow lawn, next up',
      'Sell mower, waiting',
      'Done, completed',
    ]);
  });

  test('one open prerequisite, and one task it would ideally come after', () => {
    const view = fence();
    const row: TreeRowView = {
      ...view,
      elsewhere: [],
      row: { ...view.row, state: 'leaf', inside: 0, openPrerequisites: 1 },
      task: {
        ...view.task,
        deadline: null,
        list: null,
        idealAfter: { title: 'Mow lawn', more: 0 },
      },
    };
    expect(name(row)).toBe('Paint fence, waiting, 1 open prerequisite, Ideally after Mow lawn');
  });
});

/** Rows with these keys: "A/B" is "B" under "A". */
const rows = (...keys: string[]): RowPosition[] =>
  keys.map((key) => ({ key, taskId: key.slice(key.lastIndexOf('/') + 1) }));

/** `key` with its children under it, `count` of them. */
const branch = (key: string, count: number): string[] => [
  key,
  ...Array.from({ length: count }, (_, i) => `${key}/c${String(i)}`),
];

describe('pressedBranch', () => {
  /** "A" before "C" before "D", and "B" before "C", with these places stored. */
  function tree(places: readonly TreePlace[], everywhere = false) {
    const state = deviceWith();
    addTasks(state, ['A', 'B', 'C', 'D']);
    chain(state, 'A', 'C', 'D');
    chain(state, 'B', 'C');
    return page(state, 'all', places, { ...DEFAULT_SETTINGS, expandEverywhere: everywhere });
  }
  /** The places stored once Quasar's tree asks for `expanded`. */
  const press = (places: readonly TreePlace[], expanded: string[], everywhere = false) =>
    pressedBranch(tree(places, everywhere), expanded, everywhere)?.(places);

  test('a folded row opens, and its place comes first', () => {
    expect(press([['A']], ['A', 'B'])).toEqual([['B'], ['A']]);
    expect(press([['A']], ['A', 'A/C'])).toEqual([['A', 'C'], ['A']]);
  });

  test('an open row folds, and what is open inside it stays stored', () => {
    expect(press([['A', 'C'], ['A']], ['A/C'])).toEqual([['A', 'C']]);
  });

  test('folding a task open everywhere closes all of its places', () => {
    const places = [['B'], ['A'], ['A', 'C'], ['B', 'C']];
    expect(press(places, ['A', 'B', 'B/C'], true)).toEqual([['B'], ['A']]);
    expect(press(places, ['A', 'B', 'B/C'])).toEqual([['B'], ['A'], ['B', 'C']]);
  });

  test('the change goes by the places as they are by then', () => {
    const change = pressedBranch(tree([]), ['A'], false);
    expect(change?.([['B']])).toEqual([['A'], ['B']]);
  });

  test('nothing pressed, or a row that has gone, changes nothing', () => {
    expect(press([['A']], ['A'])).toBeUndefined();
    expect(press([['A']], ['A', 'X'])).toBeUndefined();
  });
});

describe('rowPlaces', () => {
  const named = (title: string) => ({ id: title, title });
  const places = (view: Pick<TreeRowView, 'under' | 'elsewhere'>, alsoRoot = false) =>
    rowPlaces({ ...view, row: { alsoRoot } });

  test('the one here first, then the others', () => {
    const view = { under: named('Sand fence'), elsewhere: ['Buy paint', 'Fix latch'].map(named) };
    expect(places(view)).toEqual(['Sand fence', 'Buy paint', 'Fix latch']);
  });

  test('null is the top level', () => {
    expect(places({ under: null, elsewhere: [named('A')] })).toEqual([null, 'A']);
    expect(places({ under: named('A'), elsewhere: [] }, true)).toEqual(['A', null]);
  });

  test('none for a task in one place', () => {
    expect(places({ under: named('A'), elsewhere: [] })).toEqual([]);
    expect(places({ under: null, elsewhere: [] })).toEqual([]);
  });
});

describe('samePlace', () => {
  test('the same key, or else the row whose place ends most like it', () => {
    const after = rows('A', 'A/C', 'P', 'P/B', 'P/B/C');
    expect(samePlace(after, 'B/C')).toBe('P/B/C');
    expect(samePlace(after, 'A/C')).toBe('A/C');
    // The one with its very key, though another ends with all of it.
    expect(samePlace(rows('P/A/C', 'A/C'), 'A/C')).toBe('A/C');
  });

  test('the first of equals', () => {
    expect(samePlace(rows('A/C', 'B/C'), 'X/C')).toBe('A/C');
  });

  test('null for a task with no row', () => {
    expect(samePlace(rows('A', 'A/C'), 'A/B')).toBeNull();
    expect(samePlace([], 'A')).toBeNull();
  });
});

describe('focusAfterChange', () => {
  /** `parents`: what is directly above each task held, as the page has it. */
  const focus = (
    focused: string,
    before: string[],
    after: string[],
    parents: Record<Id, Id[]> = {},
  ) =>
    focusAfterChange(
      rows(...before),
      { order: rows(...after), parents: new Map(Object.entries(parents)) },
      focused,
    );

  test('a row that is still there keeps it', () => {
    expect(focus('A/B', ['A', 'A/B'], ['B', 'A', 'A/B'])).toBe('A/B');
  });

  test.each([
    ['its only other row', ['A', 'A/B'], ['B']],
    ['the next row', ['A', 'A/B', 'Z'], ['B', 'Z']],
    ['not the row before', ['Y', 'A', 'A/B'], ['Y', 'B']],
  ])('a root that goes gives it to the branch that was under it: %s', (_, before, after) => {
    expect(focus('A', before, after)).toBe('B');
  });

  test('a row whose branch moves to the top level keeps it', () => {
    expect(focus('A/B', ['A', 'A/B'], ['B'])).toBe('B');
  });

  test('a row folded away gives it to the nearest task above', () => {
    const before = ['A', 'A/B', 'Z'];
    expect(focus('A/B', before, ['P', 'Z'], { A: ['P'], B: ['A'] })).toBe('P');
    expect(focus('A/B', before, ['P', 'P/A', 'Z'], { A: ['P'], B: ['A'] })).toBe('P/A');
  });

  test('of several above it, the one it was under', () => {
    const before = ['Q', 'X', 'X/A', 'X/A/B', 'Y', 'Y/A'];
    const after = ['Q', 'Y', 'Y/A', 'X', 'X/A'];
    expect(focus('X/A/B', before, after, { A: ['X', 'Y'], B: ['Q', 'A'] })).toBe('X/A');
  });

  test('the nearest task above, shown only in a place the row was not under', () => {
    // "B" was under "A" under "X". "X" has gone, and "A" is now only under "Q", itself under "P".
    const before = ['P', 'X', 'X/A', 'X/A/B', 'Z'];
    const after = ['P', 'P/Q', 'P/Q/A', 'Z'];
    expect(focus('X/A/B', before, after, { Q: ['P'], A: ['Q'], B: ['A'] })).toBe('P/Q/A');
    // The same with "A" folded away too: "Q", which the row was never under.
    expect(focus('X/A/B', before, ['P', 'P/Q', 'Z'], { Q: ['P'], A: ['Q'], B: ['A'] })).toBe('P/Q');
  });

  test('the last row gone gives it to the one before', () => {
    expect(focus('Z', ['X', 'Y', 'Z'], ['X', 'Y'])).toBe('Y');
    expect(focus('Z', ['X', 'Y', 'Z'], ['X'])).toBe('X');
  });

  test('no rows left gives null', () => {
    expect(focus('A', ['A', 'A/B'], [])).toBeNull();
  });

  test('a repeated task with one parent completed gives it to its other place', () => {
    expect(focus('A/C', ['A', 'A/C', 'B', 'B/C'], ['B', 'B/C'], { C: ['B'] })).toBe('B/C');
  });

  test('a repeated task under a new parent follows it there, not to its copy', () => {
    const after = ['Y', 'Y/P', 'Z', 'Z/P'];
    expect(focus('X/P', ['Y', 'Y/P', 'X', 'X/P'], after, { P: ['Y', 'Z'] })).toBe('Z/P');
  });
});

describe('movedFocus', () => {
  const moved = (focused: string, before: string[], after: string[]) =>
    movedFocus(
      rows(...before),
      { order: rows(...after), parents: new Map() },
      { key: focused, control: 'check' },
    );

  test("stays on the same control of a task's row, wherever that goes", () => {
    expect(moved('A/B', ['A', 'A/B'], ['B'])).toEqual({ key: 'B', control: 'check' });
    expect(moved('A', ['A', 'Z'], ['Z', 'A'])).toEqual({ key: 'A', control: 'check' });
  });

  test("goes to another task's row itself", () => {
    expect(moved('A', ['A', 'A/B'], ['B'])).toEqual({ key: 'B', control: null });
  });

  test('is null when no row is left', () => {
    expect(moved('A', ['A'], [])).toBeNull();
  });
});

describe('rowForKey', () => {
  // "A" and "A/B" are open; "D" is folded; "Z" has nothing inside.
  const state = deviceWith();
  addTasks(state, ['A', 'B', 'C', 'D', 'E', 'Z']);
  chain(state, 'A', 'B', 'C');
  chain(state, 'D', 'E');
  const view = page(state, 'all', [['A'], ['A', 'B']]);

  test('the rows it is tested on', () => {
    expect(keys(view)).toEqual(['A', 'A/B', 'A/B/C', 'D', 'Z']);
  });

  test.each([
    ['ArrowDown', 'A/B', 'A/B/C'],
    ['ArrowDown', 'Z', 'Z'],
    ['ArrowUp', 'D', 'A/B/C'],
    ['ArrowUp', 'A', 'A'],
    ['Home', 'D', 'A'],
    ['End', 'A', 'Z'],
    // Into an open branch; a folded one only opens.
    ['ArrowRight', 'A', 'A/B'],
    ['ArrowRight', 'D', 'D'],
    ['ArrowRight', 'Z', 'Z'],
    // Out of a branch, from a row that isn't open; an open one only folds.
    ['ArrowLeft', 'A/B/C', 'A/B'],
    ['ArrowLeft', 'A/B', 'A/B'],
    ['ArrowLeft', 'D', 'D'],
    // What these do, they do to the row itself.
    ['Enter', 'D', 'D'],
    [' ', 'D', 'D'],
    ['Tab', 'D', 'D'],
  ])('%s on %s goes to %s', (pressed, from, to) => {
    expect(rowForKey(view, from, pressed)).toBe(to);
  });

  test('null for other keys, and for a row that is not there', () => {
    expect(rowForKey(view, 'A', 'x')).toBeNull();
    expect(rowForKey(view, 'A', 'Escape')).toBeNull();
    expect(rowForKey(view, 'gone', 'ArrowDown')).toBeNull();
  });
});

describe('rows on screen', () => {
  /** The window between a header of 50 px and a tab bar: 400 px. */
  const sight = { top: 50, bottom: 450 };
  /** Rows of 40 px, one under the other, the first this far from the top of the window. */
  const drawn = (names: readonly string[], top: number): DrawnRow[] =>
    names.map((key, i) => ({ key, top: top + i * 40, bottom: top + (i + 1) * 40 }));
  const names = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => `t${String(from + i)}`);

  test('rowsInSight: those at least partly between the header and the tab bar', () => {
    // Edges at 10, 50, 90, …: the first ends where the header does, and the last starts where the bar does.
    const seen = rowsInSight(drawn(names(0, 12), 10), sight);
    expect(seen.map(({ key }) => key)).toEqual(names(1, 10));
    expect(rowsInSight(drawn(names(0, 3), 20), sight).map(({ key }) => key)).toEqual(names(0, 3));
  });

  describe('rowToDrawAround', () => {
    const all = rows(...names(0, 100));

    test('scrolled down, near the end of the drawn rows: the last one wholly in sight', () => {
      // They end 290 px below the tab bar, less than three quarters of 400.
      const near = drawn(names(20, 20), -60);
      expect(rowToDrawAround(near, all, sight, true)).toEqual({ key: 't31', top: 380 });
      // 310 px.
      expect(rowToDrawAround(drawn(names(20, 20), -40), all, sight, true)).toBeNull();
    });

    test('scrolled up, near their start: the first one wholly in sight', () => {
      // They start 290 px above the header.
      expect(rowToDrawAround(drawn(names(20, 20), -240), all, sight, false)).toEqual({
        key: 't28',
        top: 80,
      });
      expect(rowToDrawAround(drawn(names(20, 20), -260), all, sight, false)).toBeNull();
    });

    test('null where no more rows are left that way', () => {
      expect(rowToDrawAround(drawn(names(90, 10), 60), all, sight, true)).toBeNull();
      expect(rowToDrawAround(drawn(names(0, 10), 60), all, sight, false)).toBeNull();
    });

    test('null when none is in sight, as after a long jump', () => {
      expect(rowToDrawAround(drawn(names(20, 5), -900), all, sight, true)).toBeNull();
      expect(rowToDrawAround(drawn(names(60, 5), 900), all, sight, false)).toBeNull();
    });

    test('null when none is drawn', () => {
      expect(rowToDrawAround([], all, sight, true)).toBeNull();
    });
  });
});

describe('rowWhereNoneIsDrawn', () => {
  const sight = { top: 50, bottom: 450 };
  const all = rows(...Array.from({ length: 100 }, (_, i) => `t${String(i)}`));
  /** Five rows of 53 px from `from`, in a tree that leaves 44 px for each of the others. */
  const at = (from: number, top: number) => {
    const drawn = Array.from({ length: 5 }, (_, i) => ({
      key: `t${String(from + i)}`,
      top: top + i * 53,
      bottom: top + (i + 1) * 53,
    }));
    const tree = { top: top - from * 44, bottom: top + 5 * 53 + (95 - from) * 44 };
    return rowWhereNoneIsDrawn(drawn, all, sight, tree);
  };

  test('past the drawn rows: by the space for those not drawn, not by how high the drawn ones are', () => {
    // t25 starts 1,000 px above the header's edge: 22.7 rows of 44 px. By 53 px it would be t44.
    expect(at(20, 50 - 1000 - 5 * 53)).toBe('t48');
    // t59 ends 1,000 px below it. By 53 px it would be t42.
    expect(at(60, 50 + 1000)).toBe('t38');
  });

  test("at the tree's ends: its first or last row", () => {
    expect(at(60, 50 + 60 * 44)).toBe('t0');
    expect(at(20, 450 - 5 * 53 - 75 * 44)).toBe('t91');
    expect(at(5, 5000)).toBe('t0');
    expect(at(90, -5000)).toBe('t99');
  });

  test('null when none is drawn, one is not in the tree, or none is left that way', () => {
    const tree = { top: 0, bottom: 4400 };
    expect(rowWhereNoneIsDrawn([], all, sight, tree)).toBeNull();
    const gone = [{ key: 'gone', top: 900, bottom: 940 }];
    expect(rowWhereNoneIsDrawn(gone, all, sight, tree)).toBeNull();
    expect(at(95, -5000)).toBeNull();
    expect(at(0, 5000)).toBeNull();
  });
});

describe('scrolledBy', () => {
  test('what the user scrolled, either way, but for rounding', () => {
    expect(scrolledBy(1000, 1150, 9000)).toBe(150);
    expect(scrolledBy(1000, 850, 9000)).toBe(-150);
    expect(scrolledBy(1000, 1000.6, 9000)).toBe(0);
  });

  test('not what the browser moved, as the page got too short', () => {
    expect(scrolledBy(1000, 700, 700)).toBe(0);
    // The user went on from there.
    expect(scrolledBy(1000, 600, 700)).toBe(-100);
  });
});

describe('sameOrder', () => {
  test('the same rows one after the other', () => {
    expect(sameOrder(rows('A', 'A/B', 'C'), rows('A', 'A/B', 'C'))).toBe(true);
    expect(sameOrder(rows(), rows())).toBe(true);
  });

  test('not with one more, one less, another, or in another order', () => {
    expect(sameOrder(rows('A', 'B'), rows('A', 'B', 'C'))).toBe(false);
    expect(sameOrder(rows('A', 'B'), rows('A'))).toBe(false);
    expect(sameOrder(rows('A', 'B'), rows('A', 'C'))).toBe(false);
    expect(sameOrder(rows('A', 'B'), rows('B', 'A'))).toBe(false);
  });
});

describe('scrollLost', () => {
  test('put back where it was before a scroll, or near it: that scroll, either way', () => {
    expect(scrollLost(3624, 3808, 3624)).toBe(184);
    expect(scrollLost(3808, 3624, 3817)).toBe(-184);
  });

  test('still where the scroll took it, but for rounding: nothing', () => {
    expect(scrollLost(3624, 3808, 3808)).toBe(0);
    expect(scrollLost(3624, 3808, 3807.6)).toBe(0);
  });
});

describe('rowToHold', () => {
  const ROW = 30;
  /** Rows on screen one under the other, the first 60 px from the top of the window. */
  const placed = (keys: readonly string[]): PlacedRow[] =>
    keys.map((key, i) => ({ key, top: 60 + i * ROW }));
  /** What the page holds on to, all rows being on screen unless `onScreen` says which. */
  const hold = (before: string[], after: string[], onScreen = before) =>
    rowToHold(rows(...before), placed(onScreen), rows(...after));
  const far = (root: string) => Array.from({ length: 60 }, (_, i) => `${root}/x${String(i)}`);

  test('the top row moved to the end: the next, with the top it had', () => {
    expect(hold(['X', 'Y', 'Z'], ['Y', 'Z', 'X'])).toEqual({ key: 'Y', top: 60 + ROW });
  });

  test("the top row's place gone, with a copy far above or below: the next", () => {
    const onScreen = ['A/C', 'Y', 'Z'];
    const copy = ['B', 'B/C', ...far('B')];
    expect(hold(['A', ...onScreen], [...copy, 'Y', 'Z'], onScreen)?.key).toBe('Y');
    expect(hold(['A', ...onScreen], ['Y', 'Z', ...far('Z'), 'B', 'B/C'], onScreen)?.key).toBe('Y');
    expect(hold([...copy, 'A', ...onScreen], [...copy, 'Y', 'Z'], onScreen)?.key).toBe('Y');
  });

  test('every key changed: the first, by its new key', () => {
    expect(hold(['A', 'A/B'], ['P', 'P/A', 'P/A/B'])).toEqual({ key: 'P/A', top: 60 });
  });

  test('most keys changed, and a branch added after them: the first of those', () => {
    const after = ['P', 'P/A', 'P/A/B', 'P/A/C', 'P/Q', ...far('P/Q'), 'Z'];
    expect(hold(['A', 'A/B', 'A/C', 'Z'], after)?.key).toBe('P/A');
  });

  test('a repeated branch longer than the rows kept goes: the first row kept, not its copy', () => {
    const copy = ['P', ...branch('P/A', 8), ...far('P')];
    const onScreen = [...branch('Q/A', 8), 'R', 'S', 'T'];
    const held = hold([...copy, 'Q', ...onScreen], [...copy, 'Q', 'R', 'S', 'T'], onScreen);
    expect(held).toEqual({ key: 'R', top: 60 + 9 * ROW });
  });

  test('a branch moved to another task in one change takes the page with it', () => {
    const onScreen = [...branch('P/A', 8), 'R', 'S', 'T'];
    const after = ['P', 'Q', ...branch('Q/A', 8), ...far('Q'), 'R', 'S', 'T'];
    expect(hold(['P', ...onScreen], after, onScreen)?.key).toBe('Q/A');
  });

  test('the same when a copy of it stays far above', () => {
    const copy = ['Y', ...branch('Y/P', 8), ...far('Y')];
    const onScreen = [...branch('X/P', 8), 'R', 'S', 'T'];
    const after = [...copy, 'Z', ...branch('Z/P', 8), ...far('Z'), 'R', 'S', 'T'];
    expect(hold([...copy, 'X', ...onScreen], after, onScreen)?.key).toBe('Z/P');
  });

  test("a loop's task that is both a root and under another leaves that other", () => {
    const root = [...branch('A', 8), ...far('W')];
    const onScreen = [...branch('L/A', 8), 'R', 'S', 'T'];
    const after = [...root, 'L', 'R', 'S', 'T'];
    expect(hold([...root, 'L', ...onScreen], after, onScreen)?.key).toBe('R');
  });

  test('equal runs: the one of rows that kept their key', () => {
    expect(hold(['A', 'Z'], ['P', 'P/A', 'Z'])).toEqual({ key: 'Z', top: 60 + ROW });
  });

  test('equal runs of one kind: the one that starts highest', () => {
    // "X", "Y" and "W", "Z" both keep their order, but moved past each other.
    expect(hold(['X', 'W', 'Y', 'Z'], ['W', 'Z', 'X', 'Y'])?.key).toBe('X');
  });

  test('two rows that become one count once', () => {
    const before = ['X', 'X/A', 'Y', 'Y/A', 'R'];
    expect(hold(before, ['P', 'P/A', 'R'], ['X/A', 'Y/A', 'R'])?.key).toBe('R');
  });

  test('a run need not be side by side', () => {
    expect(hold(['X', 'M', 'Y', 'N', 'Z'], ['N', 'X', 'Y', 'Z', 'M'])?.key).toBe('X');
  });

  test('only a copy left: the copy', () => {
    const before = ['B', 'B/C', 'A', 'A/C'];
    expect(hold(before, ['B', 'B/C'], ['A/C'])).toEqual({ key: 'B/C', top: 60 });
  });

  test('nothing left gives null', () => {
    expect(hold(['A', 'B'], ['Z'])).toBeNull();
    expect(hold(['A', 'B'], [])).toBeNull();
    expect(hold(['A'], ['A'], [])).toBeNull();
  });
});
