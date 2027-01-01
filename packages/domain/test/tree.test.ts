import { describe, expect, test } from 'vitest';
import type { CreatedTask, Id, Link } from '../src/model.ts';
import type { PresetInput } from '../src/presets.ts';
import { DEFAULT_PRESET_VIEW, defaultPresetView, type PresetView } from '../src/settings.ts';
import {
  foldPlace,
  isHiddenHere,
  MAX_OPEN_PLACES,
  MAX_TREE_ROWS,
  openPlace,
  treeRows,
  treeShape,
  treeTasks,
  trimPlaces,
  type TreeDirection,
  type TreePlace,
  type TreeRow,
  type TreeTasks,
} from '../src/tree.ts';
import { chain, created, link, list, random } from './fixtures.ts';

// Node and browsers have `performance`; the domain's own types leave it out.
declare const performance: { now(): number };

/** Every filter off, completed tasks shown. */
const view = (opts: Partial<PresetView> = {}): PresetView => ({ ...DEFAULT_PRESET_VIEW, showCompleted: true, ...opts });
/** Today as it is before the user changes it: Next up is on. */
const today: PresetView = defaultPresetView('today');
const byTitle: Partial<PresetView> = { sorts: [{ by: 'title', direction: 'asc' }] };

// Alice's lists, and one of bob's that she can't see.
const lists = new Map([list('Home', 'alice'), list('Work', 'alice'), list('Hidden', 'bob')].map((l) => [l.id, l]));

/** A task in Home. All are created at the same time, so the display order is by ID. */
const t = (id: Id, opts: Partial<CreatedTask> = {}): CreatedTask => created(id, '2026-01-01T00:00:00Z', { listId: 'Home', ...opts });
const DONE = { completedAt: '2026-11-18T09:00:00Z' };
const DUE_TODAY = { schedule: '2026-11-18' };

/** Today is Wednesday 2026-11-18 in London. */
const input = (tasks: CreatedTask[], links: Link[] = []): PresetInput => ({
  access: { lists, tasks: new Map(tasks.map((task) => [task.id, task])), grants: [] },
  lists,
  tasks,
  links,
  userId: 'alice',
  defaultListId: 'Home',
  timeZone: 'Europe/London',
  now: Temporal.Instant.from('2026-11-18T12:00:00Z'),
});

const ids = (held: TreeTasks): Id[] => held.tasks.map((task) => task.id);

/** The whole tree with every branch open: a line for each row, indented by how deep it is. */
function outline(held: TreeTasks, direction: TreeDirection = 'after'): string[] {
  const { roots, children } = treeShape(held, direction);
  const lines = (id: Id, depth: number): string[] => ['  '.repeat(depth) + id, ...(children.get(id) ?? []).flatMap((child) => lines(child, depth + 1))];
  return roots.flatMap((root) => lines(root, 0));
}

describe('the tasks a tree holds', () => {
  test('with Next up on, a blocked task that comes after a next-up one of the preset', () => {
    const held = treeTasks(input([t('Buy paint', DUE_TODAY), t('Paint fence', DUE_TODAY)], [link('Buy paint', 'Paint fence')]), 'today', today);
    expect(ids(held)).toEqual(['Buy paint', 'Paint fence']);
    expect(held.hiddenCount).toBe(0);
    expect([...held.dates.keys()]).toEqual(['Buy paint', 'Paint fence']);
    expect([...held.nextUp]).toEqual(['Buy paint']);
  });

  test('with Next up on, not a task blocked only from outside the preset', () => {
    const held = treeTasks(input([t('Buy paint'), t('Paint fence', DUE_TODAY)], [link('Buy paint', 'Paint fence')]), 'today', today);
    expect(ids(held)).toEqual([]);
    expect(held.hiddenCount).toBe(1);
  });

  describe('between two that match', () => {
    const chain = [link('A', 'X'), link('X', 'B')];
    const homeOnly: Partial<PresetView> = { filterLists: ['Home'] };
    const between = (x: Partial<CreatedTask>, opts: Partial<PresetView> = {}, links = chain, a: Partial<CreatedTask> = {}) =>
      treeTasks(input([t('A', a), t('X', { listId: 'Work', ...x }), t('B')], links), 'all', view({ ...homeOnly, ...opts }));

    test.each([true, false])('an incomplete task that connects them, with showBlocked %s', (showBlocked) => {
      const held = between({}, { showBlocked });
      expect(ids(held)).toEqual(['A', 'B', 'X']);
      expect([...held.connecting]).toEqual(['X']);
      expect([...held.dates.keys()].sort()).toEqual(['A', 'B', 'X']);
      // The preset has "X", and its filter leaves it out, but the tree has it all the same.
      expect(held.hiddenCount).toBe(0);
      expect(outline(held)).toEqual(['A', '  X', '    B']);
    });

    test('several in a row, and not one that leads to only one of them', () => {
      const work = { listId: 'Work' };
      const tasks = [t('A'), t('B'), t('X', work), t('Y', work), t('before', work), t('after', work)];
      const links = [link('A', 'X'), link('X', 'Y'), link('Y', 'B'), link('before', 'A'), link('B', 'after')];
      const held = treeTasks(input(tasks, links), 'all', view(homeOnly));
      expect([...held.connecting].sort()).toEqual(['X', 'Y']);
      expect(held.hiddenCount).toBe(2);
    });

    test('not a completed one', () => {
      expect(ids(between(DONE))).toEqual(['A', 'B']);
    });

    test('not one after a completed task, shown or not', () => {
      expect(ids(between({}, {}, chain, DONE))).toEqual(['B', 'A']);
      expect(ids(between({}, { showCompleted: false }, chain, DONE))).toEqual(['B']);
    });

    test("not one the user can't see", () => {
      expect(ids(between({ listId: 'Hidden' }))).toEqual(['A', 'B']);
    });

    test('not one joined by a preferred link', () => {
      expect(ids(between({}, {}, [link('A', 'X', { kind: 'soft' }), link('X', 'B')]))).toEqual(['A', 'B']);
      expect(ids(between({}, {}, [link('A', 'X'), link('X', 'B', { kind: 'soft' })]))).toEqual(['A', 'B']);
    });

    test('one that a toggle hides', () => {
      const held = treeTasks(input([t('A'), t('X', { schedule: '2026-11-20' }), t('B')], chain), 'all', view({ showLater: false }));
      expect([...held.connecting]).toEqual(['X']);
    });
  });

  test('with Next up on, a blocked task reached through one outside the filter', () => {
    const tasks = [t('A', DUE_TODAY), t('X'), t('B', DUE_TODAY), t('blocker'), t('C', DUE_TODAY)];
    const held = treeTasks(input(tasks, [link('A', 'X'), link('X', 'B'), link('blocker', 'C')]), 'today', today);
    expect(ids(held).sort()).toEqual(['A', 'B', 'X']);
    expect(held.hiddenCount).toBe(1);
  });

  test('with Next up on, not a task that comes only after one blocked from outside the preset', () => {
    const tasks = [t('blocker'), t('B', DUE_TODAY), t('C', DUE_TODAY)];
    const held = treeTasks(input(tasks, [link('blocker', 'B'), link('B', 'C')]), 'today', today);
    expect(ids(held)).toEqual([]);
    expect(held.hiddenCount).toBe(2);
  });

  test('with Next up on, completed tasks follow their own toggle', () => {
    const from = input([t('A', DONE), t('B', DONE), t('C')], [link('C', 'B')]);
    expect(ids(treeTasks(from, 'all', view({ showBlocked: false })))).toEqual(['C', 'A', 'B']);
    expect(ids(treeTasks(from, 'all', view({ showBlocked: false, showCompleted: false })))).toEqual(['C']);
  });

  test('a condition for next up in the advanced filter leaves blocked tasks out', () => {
    const from = input([t('A', DUE_TODAY), t('B', DUE_TODAY)], [link('A', 'B')]);
    const filterAdvanced: PresetView['filterAdvanced'] = { match: 'all', items: [{ field: 'nextUp', op: 'yes' }] };
    const held = treeTasks(from, 'today', { ...today, filterAdvanced });
    expect(ids(held)).toEqual(['A']);
    expect(held.hiddenCount).toBe(1);
  });

  test('an advanced filter takes the place of Next up, which stays stored', () => {
    const from = input([t('A'), t('B', DUE_TODAY)], [link('A', 'B')]);
    const filterAdvanced: PresetView['filterAdvanced'] = { match: 'all', items: [{ field: 'list', op: 'any', listIds: ['Home'] }] };
    expect(ids(treeTasks(from, 'today', today))).toEqual([]);
    expect(ids(treeTasks(from, 'today', { ...today, filterAdvanced }))).toEqual(['B']);
  });

  test('All and Any say which filters count, and Next up applies whichever it is', () => {
    const tasks = [t('A'), t('B', { listId: 'Work', deadline: '2026-11-18' }), t('C', { listId: 'Work' }), t('D', { deadline: '2026-11-18' }), t('E'), t('F', { listId: 'Work' })];
    const from = input(tasks, [link('A', 'B'), link('F', 'E')]);
    const filters: Partial<PresetView> = { filterLists: ['Home'], filterDeadline: 'today', showBlocked: false };
    // "A" has an implied deadline today, from "B".
    expect(ids(treeTasks(from, 'all', view({ ...filters, filterMatch: 'all' })))).toEqual(['A', 'D']);
    // "E" waits only on "F", which is outside the filter.
    expect(ids(treeTasks(from, 'all', view({ ...filters, filterMatch: 'any' })))).toEqual(['A', 'B', 'D']);
  });

  test("Upcoming's tasks that have no schedule are listed by their own deadline", () => {
    const held = treeTasks(input([t('A', { deadline: '2026-11-20' }), t('B', { schedule: '2026-11-20', deadline: '2026-11-21' })]), 'upcoming', view());
    expect([...held.asDeadline]).toEqual(['A']);
    expect([...treeTasks(input([t('A', { deadline: '2026-11-20' })]), 'all', view()).asDeadline]).toEqual([]);
  });
});

describe('how tasks nest', () => {
  const both = (tasks: CreatedTask[], links: Link[]) => {
    const held = treeTasks(input(tasks, links), 'all', view());
    return { after: outline(held, 'after'), before: outline(held, 'before') };
  };

  test('a task goes under each one it waits on, and reversed under each that waits on it', () => {
    expect(both([t('A'), t('B'), t('C')], [link('A', 'C'), link('B', 'C')])).toEqual({
      after: ['A', '  C', 'B', '  C'],
      before: ['C', '  A', '  B'],
    });
  });

  test('the parents of each task are given too', () => {
    const held = treeTasks(input([t('A'), t('B'), t('C')], [link('B', 'C'), link('A', 'C')]), 'all', view());
    expect([...treeShape(held, 'after').parents]).toEqual([['C', ['A', 'B']]]);
    expect([...treeShape(held, 'before').parents]).toEqual([
      ['A', ['C']],
      ['B', ['C']],
    ]);
  });

  test('an incomplete task never goes under a completed one', () => {
    expect(both([t('A', DONE), t('B')], [link('A', 'B')])).toEqual({ after: ['B', 'A'], before: ['B', '  A'] });
    expect(both([t('A'), t('B', DONE)], [link('A', 'B')])).toEqual({ after: ['A', '  B'], before: ['A', 'B'] });
  });

  test('a completed task goes under another completed one', () => {
    expect(both([t('A', DONE), t('B', DONE)], [link('A', 'B')])).toEqual({ after: ['A', '  B'], before: ['B', '  A'] });
  });

  test('preferred links nest nothing', () => {
    expect(both([t('A'), t('B')], [link('A', 'B', { kind: 'soft' })])).toEqual({ after: ['A', 'B'], before: ['A', 'B'] });
  });

  test('two links between the same tasks nest them once', () => {
    const links = [link('A', 'B'), link('A', 'B', { id: 'again' })];
    expect(both([t('A'), t('B')], links)).toEqual({ after: ['A', '  B'], before: ['B', '  A'] });
    const shape = treeShape(treeTasks(input([t('A'), t('B')], links), 'all', view()), 'after');
    expect(shape.parents.get('B')).toEqual(['A']);
  });
});

describe('tasks in a flagged loop', () => {
  const loop = [link('A', 'B'), link('B', 'A')];
  const tasks = [t('A', DUE_TODAY), t('B', DUE_TODAY), t('P', DUE_TODAY)];
  const afterP = input(tasks, [...loop, link('P', 'A')]);

  test('are roots', () => {
    const held = treeTasks(input(tasks.slice(0, 2), loop), 'all', view());
    expect([...held.inLoop].sort()).toEqual(['A', 'B']);
    expect([...held.alwaysRoots].sort()).toEqual(['A', 'B']);
    expect(outline(held, 'after')).toEqual(['A', 'B']);
    expect(outline(held, 'before')).toEqual(['A', 'B']);
  });

  test('are roots as well as under what they wait on outside the loop', () => {
    const held = treeTasks(afterP, 'all', view());
    expect(outline(held, 'after')).toEqual(['A', 'B', 'P', '  A']);
    expect(outline(held, 'before')).toEqual(['A', '  P', 'B']);
  });

  test('with Next up on, show only under a next-up task they come after', () => {
    const held = treeTasks(afterP, 'today', { ...today, sorts: [] });
    expect(outline(held, 'after')).toEqual(['P', '  A']);
    expect(outline(held, 'before')).toEqual(['A', '  P']);
    expect([...held.inLoop]).toEqual(['A']);
    expect(held.alwaysRoots.size).toBe(0);
    expect(held.hiddenCount).toBe(1);
  });

  test('are roots again when an advanced filter takes the place of Next up', () => {
    const filterAdvanced: PresetView['filterAdvanced'] = { match: 'all', items: [{ field: 'list', op: 'any', listIds: ['Home'] }] };
    expect(outline(treeTasks(afterP, 'today', { ...today, sorts: [], filterAdvanced }))).toEqual(['A', 'B', 'P', '  A']);
  });

  test('are not roots when they only connect two that match', () => {
    const from = input([t('A', { listId: 'Work' }), t('B', { listId: 'Work' }), t('P'), t('Z')], [...loop, link('P', 'A'), link('A', 'Z')]);
    const held = treeTasks(from, 'all', view({ filterLists: ['Home'] }));
    expect([...held.inLoop]).toEqual(['A']);
    expect(held.alwaysRoots.size).toBe(0);
    expect(outline(held)).toEqual(['P', '  A', '    Z']);
  });
});

describe('the order of a tree', () => {
  test('the sorts order the roots, and the tasks under each', () => {
    const tasks = [t('1', { title: 'D' }), t('2', { title: 'B' }), t('3', { title: 'C' }), t('4', { title: 'A' })];
    const held = treeTasks(input(tasks, [link('4', '1'), link('4', '3')]), 'all', view(byTitle));
    expect(outline(held)).toEqual(['4', '  3', '  1', '2']);
  });

  test('dependency order, over all the tasks at once', () => {
    // "C" before "B" puts "C" first, under "D" as anywhere else.
    const held = treeTasks(input([t('A'), t('B'), t('C'), t('D')], [link('D', 'B'), link('D', 'C'), link('C', 'B')]), 'all', view({ sorts: [{ by: 'dependency', direction: 'asc' }] }));
    expect(outline(held)).toEqual(['A', 'D', '  C', '    B', '  B']);
  });

  test('completed tasks are last at each level', () => {
    const held = treeTasks(input([t('A', DONE), t('B'), t('C', DONE), t('D')], [link('B', 'C'), link('B', 'D')]), 'all', view());
    expect(outline(held)).toEqual(['B', '  D', '  C', 'A']);
  });

  test("Today's completed tasks are in the order they were completed", () => {
    const held = treeTasks(input([t('A', { completedAt: '2026-11-18T10:00:00Z' }), t('B', DONE), t('C', DUE_TODAY)]), 'today', view());
    expect(ids(held)).toEqual(['C', 'B', 'A']);
  });

  test('Upcoming is by day, completed tasks last in theirs, and the connecting ones come last', () => {
    const tasks = [
      t('A connecting'),
      t('Friday', { schedule: '2026-11-20' }),
      t('Saturday', { schedule: '2026-11-21' }),
      t('Thursday done', { ...DONE, schedule: '2026-11-19' }),
      t('Thursday', { deadline: '2026-11-19' }),
      t('Thursday at nine', { schedule: '2026-11-19T09:00+00:00[Europe/London]' }),
    ];
    const held = treeTasks(input(tasks, [link('Friday', 'A connecting'), link('A connecting', 'Saturday')]), 'upcoming', view());
    expect(ids(held)).toEqual(['Thursday at nine', 'Thursday', 'Thursday done', 'Friday', 'Saturday', 'A connecting']);
    expect(outline(held)).toEqual(['Thursday at nine', 'Thursday', 'Thursday done', 'Friday', '  A connecting', '    Saturday']);
  });

  test("the sorts order Upcoming's connecting tasks too", () => {
    const tasks = [t('1', { title: 'D' }), t('2', { title: 'C' }), t('Friday', { schedule: '2026-11-20' }), t('Saturday', { schedule: '2026-11-21' })];
    const links = ['1', '2'].flatMap((id) => [link('Friday', id), link(id, 'Saturday')]);
    const held = treeTasks(input(tasks, links), 'upcoming', view(byTitle));
    expect(ids(held)).toEqual(['Friday', 'Saturday', '2', '1']);
  });
});

/** A place written as the way down: "A/C" is "C" under "A". */
const place = (text: string): TreePlace => text.split('/');
const places = (...texts: string[]): TreePlace[] => texts.map(place);

interface Opts {
  direction?: TreeDirection;
  everywhere?: boolean;
  maxRows?: number;
}

const build = (held: TreeTasks, stored: readonly TreePlace[], { direction = 'after', everywhere = false, maxRows }: Opts = {}) =>
  treeRows(held, treeShape(held, direction), { places: stored, everywhere }, maxRows);

/** A line for each row, indented by how deep it is: "v" is open, and "+2" is folded with two tasks inside. */
const lines = (rows: readonly TreeRow[]): string[] =>
  rows.map((row) => {
    expect(row.place.at(-1)).toBe(row.taskId);
    const state = { leaf: '', open: ' v', folded: ` +${String(row.inside)}` }[row.state];
    return '  '.repeat(row.place.length - 1) + row.taskId + state;
  });
const draw = (held: TreeTasks, stored: readonly TreePlace[], opts: Opts = {}): string[] => lines(build(held, stored, opts).rows);

const all = (tasks: CreatedTask[], links: Link[], opts: Partial<PresetView> = {}): TreeTasks => treeTasks(input(tasks, links), 'all', view(opts));
/** "C" waits on "A" and on "B", and "D" on "C". */
const shared = (): TreeTasks => all([t('A'), t('B'), t('C'), t('D')], [link('A', 'C'), link('B', 'C'), link('C', 'D')]);

describe('the rows of open branches', () => {
  test('expanding a task shows what waits on it', () => {
    const held = all([t('A'), t('B')], [link('A', 'B')]);
    expect(draw(held, [])).toEqual(['A +1']);
    expect(draw(held, places('A'))).toEqual(['A v', '  B']);
  });

  test('reversed, a goal is a root, with what it waits on under it', () => {
    const held = all([t('A'), t('B')], [link('A', 'B')]);
    expect(draw(held, places('B'), { direction: 'before' })).toEqual(['B v', '  A']);
  });

  test('expanding a repeated task expands only that place', () => {
    expect(draw(shared(), places('A', 'B', 'A/C'))).toEqual(['A v', '  C v', '    D', 'B v', '  C +1']);
  });

  test('with the setting on, expanding a repeated task expands it everywhere', () => {
    const everywhere = true;
    expect(draw(shared(), places('A', 'B', 'A/C'), { everywhere })).toEqual(['A v', '  C v', '    D', 'B v', '  C v', '    D']);
    expect(draw(shared(), places('A', 'B'), { everywhere })).toEqual(['A v', '  C +1', 'B v', '  C +1']);
  });

  test('each row has its place', () => {
    expect(build(shared(), places('A', 'A/C')).rows.map((row) => row.place)).toEqual(places('A', 'A/C', 'A/C/D', 'B'));
  });

  test('a folded task counts the different tasks anywhere inside', () => {
    const held = all([t('A'), t('B'), t('C'), t('D')], [link('A', 'B'), link('A', 'C'), link('B', 'D'), link('C', 'D')]);
    expect(draw(held, [])).toEqual(['A +3']);
    expect(draw(held, [], { direction: 'before' })).toEqual(['D +3']);
    expect(build(held, places('A')).rows.map((row) => row.inside)).toEqual([0, 1, 1]);
  });

  test('the connecting tasks inside count', () => {
    const held = all([t('A'), t('X', { listId: 'Work' }), t('B')], [link('A', 'X'), link('X', 'B')], { filterLists: ['Home'] });
    expect([...held.connecting]).toEqual(['X']);
    expect(draw(held, [])).toEqual(['A +2']);
  });

  describe('the open prerequisites of a row', () => {
    const badges = (held: TreeTasks, stored: TreePlace[] = [], opts: Opts = {}) =>
      build(held, stored, opts).rows.map((row) => `${row.place.join('/')} ${String(row.openPrerequisites)}`);
    /** Today, with Next up off. */
    const onToday = (tasks: CreatedTask[], links: Link[]) => treeTasks(input(tasks, links), 'today', view());

    test('are counted when the tree has none of them', () => {
      expect(badges(onToday([t('A'), t('B', DUE_TODAY)], [link('A', 'B')]))).toEqual(['B 1']);
      const links = [link('A', 'B'), link('X', 'B'), link('done', 'B'), link('preferred', 'B', { kind: 'soft' })];
      expect(badges(onToday([t('A'), t('X'), t('done', DONE), t('preferred'), t('B', DUE_TODAY)], links))).toEqual(['B 2', 'done 0']);
    });

    test('are 0 when the tree has one of them', () => {
      const [a, b] = [t('A', DUE_TODAY), t('B', DUE_TODAY)];
      expect(badges(onToday([a, b], [link('A', 'B')]), places('A'))).toEqual(['A 0', 'A/B 0']);
      expect(badges(onToday([a, b, t('X')], [link('A', 'B'), link('X', 'B')]), places('A'))).toEqual(['A 0', 'A/B 0']);
      expect(badges(onToday([a, b], [link('A', 'B')]), [], { direction: 'before' })).toEqual(['B 0']);
    });

    test('are counted for a task with nothing under it when reversed', () => {
      const held = onToday([t('A'), t('B', DUE_TODAY), t('C', DUE_TODAY)], [link('A', 'B'), link('B', 'C')]);
      expect(badges(held, places('C'), { direction: 'before' })).toEqual(['C 0', 'C/B 1']);
    });

    test('are 0 for tasks in a loop, which say that instead', () => {
      const loop = [link('A', 'B'), link('B', 'A')];
      expect(badges(onToday([t('A', DUE_TODAY), t('B', DUE_TODAY)], loop))).toEqual(['A 0', 'B 0']);
      // Neither "B" nor "X" is in the tree.
      expect(badges(onToday([t('A', DUE_TODAY), t('B'), t('X')], [...loop, link('X', 'A')]))).toEqual(['A 0']);
    });
  });

  describe('where else a task is', () => {
    const elsewhere = (held: TreeTasks, stored: TreePlace[]) =>
      build(held, stored).rows.map((row) => `${row.place.join('/')}: ${[...row.elsewhere, ...(row.alsoRoot ? ['root'] : [])].join(', ')}`);

    test('is the other tasks it is directly under, and not where those are', () => {
      expect(elsewhere(shared(), places('A', 'A/C', 'B', 'B/C'))).toEqual(['A: ', 'A/C: B', 'A/C/D: ', 'B: ', 'B/C: A', 'B/C/D: ']);
    });

    test("is in the tree's order", () => {
      const held = all([t('1', { title: 'C' }), t('2', { title: 'B' }), t('3', { title: 'A' }), t('4', { title: 'D' })], [link('1', '4'), link('2', '4'), link('3', '4')], byTitle);
      expect(elsewhere(held, places('3'))).toEqual(['3: ', '3/4: 2, 1', '2: ', '1: ']);
    });

    test("is the top level too for a loop's task under another", () => {
      const held = all([t('A'), t('B'), t('P')], [link('A', 'B'), link('B', 'A'), link('P', 'A')]);
      expect(elsewhere(held, places('P'))).toEqual(['A: P', 'B: ', 'P: ', 'P/A: root']);
    });
  });
});

describe('open branches when what is above them changes', () => {
  const abc = (a: Partial<CreatedTask> = {}, opts: Partial<PresetView> = {}) => all([t('A', a), t('B'), t('C')], [link('A', 'B'), link('B', 'C')], opts);

  test('a branch stays open at the top level once the task above it is completed, and Undo puts it back', () => {
    const stored = places('A/B', 'A');
    expect(draw(abc(), stored)).toEqual(['A v', '  B v', '    C']);
    expect(draw(abc(DONE, { showCompleted: false }), stored)).toEqual(['B v', '  C']);
    expect(draw(abc(DONE), stored)).toEqual(['B v', '  C', 'A']);
  });

  test('a root that now waits on another is open under it', () => {
    const held = all([t('B'), t('C'), t('P')], [link('B', 'C'), link('P', 'B')]);
    expect(draw(held, places('B'))).toEqual(['P +2']);
    expect(draw(held, openPlace(places('B'), place('P')))).toEqual(['P v', '  B v', '    C']);
  });

  test('a branch is open in a preset without the task above it', () => {
    const held = treeTasks(input([t('P'), t('A', DUE_TODAY), t('B', DUE_TODAY)], [link('P', 'A'), link('A', 'B')]), 'today', view());
    expect(draw(held, places('P/A'))).toEqual(['A v', '  B']);
  });

  test('the way down that still holds says which of its places is open', () => {
    const tasks = [t('A'), t('B'), t('C'), t('D'), t('P')];
    const links = [link('A', 'C'), link('B', 'C'), link('C', 'D')];
    const stored = places('A', 'B', 'A/C');
    expect(draw(all(tasks, links), stored)).toEqual(['A v', '  C v', '    D', 'B v', '  C +1', 'P']);
    // "A" is no longer a root, so its places are read from the end.
    expect(draw(all(tasks, [...links, link('P', 'A')]), openPlace(stored, place('P')))).toEqual(['B v', '  C +1', 'P v', '  A v', '    C v', '      D']);
    // "A" is no longer above "C", so "C" is open wherever it is.
    expect(draw(all(tasks, links.slice(1)), stored)).toEqual(['A', 'B v', '  C v', '    D', 'P']);
  });

  test("a loop's task that is opened at the top level stays folded under another", () => {
    const held = all([t('A'), t('B'), t('P'), t('Z')], [link('A', 'B'), link('B', 'A'), link('P', 'A'), link('A', 'Z')]);
    expect(draw(held, places('A', 'P'))).toEqual(['A v', '  Z', 'B', 'P v', '  A +1']);
    expect(draw(held, places('P/A', 'P'))).toEqual(['A +1', 'B', 'P v', '  A v', '    Z']);
  });

  test('a place whose task is not in the tree opens nothing', () => {
    expect(draw(abc(), places('gone', 'A/gone'))).toEqual(['A +2']);
  });
});

describe('opening and folding', () => {
  const fold = (held: TreeTasks, stored: TreePlace[], text: string, everywhere = false) => foldPlace(treeShape(held, 'after'), { places: stored, everywhere }, place(text));

  test('a place that is opened comes first, once', () => {
    expect(openPlace(places('A', 'B'), place('A/C'))).toEqual(places('A/C', 'A', 'B'));
    expect(openPlace(places('A', 'A/C', 'B'), place('A/C'))).toEqual(places('A/C', 'A', 'B'));
  });

  test('what was open inside a folded branch is open again when it is unfolded', () => {
    const folded = fold(shared(), places('A', 'A/C'), 'A');
    expect(draw(shared(), folded)).toEqual(['A +2', 'B +2']);
    expect(draw(shared(), openPlace(folded, place('A')))).toEqual(['A v', '  C v', '    D', 'B +2']);
  });

  test('folding closes only that place', () => {
    expect(fold(shared(), places('A', 'B', 'A/C', 'B/C'), 'A/C')).toEqual(places('A', 'B', 'B/C'));
  });

  test('with the setting on, folding one closes all', () => {
    expect(fold(shared(), places('A', 'B', 'A/C', 'B/C'), 'A/C', true)).toEqual(places('A', 'B'));
  });

  test('a row opened through an outdated place is closed', () => {
    const held = all([t('B'), t('C'), t('P')], [link('B', 'C'), link('P', 'B')]);
    expect(fold(held, places('P', 'B', 'gone/B'), 'P/B')).toEqual(places('P'));
  });
});

describe('trimPlaces', () => {
  const known = new Set(['A', 'B', 'C']);

  test('cuts each place to what follows its last unknown task', () => {
    expect(trimPlaces(places('A/B', 'gone/B/C', 'A/gone/C'), known)).toEqual(places('A/B', 'B/C', 'C'));
  });

  test('leaves out those with nothing left, and repeats', () => {
    expect(trimPlaces(places('A/gone', 'gone/B', 'A', 'B', 'gone'), known)).toEqual(places('B', 'A'));
  });

  test('keeps the newest, up to the limit', () => {
    const many = Array.from({ length: MAX_OPEN_PLACES + 10 }, (_, i) => [`t${String(i)}`]);
    const unknown = [['gone'], ...many];
    expect(trimPlaces(unknown, new Set(many.flat()))).toEqual(many.slice(0, MAX_OPEN_PLACES));
  });
});

describe('the limit on rows', () => {
  const held = all([t('A'), t('B'), t('C'), t('D'), t('E')], [link('A', 'B'), link('A', 'C'), link('D', 'E')]);

  test.each([
    [3, ['A v', '  B', '  C', 'D v', '  E'], false],
    [2, ['A v', '  B', '  C', 'D +1'], true],
    [1, ['A +2', 'D v', '  E'], true],
    [0, ['A +2', 'D +1'], true],
  ])('with at most %i, a branch that would pass it stays folded whole', (maxRows, expected, limited) => {
    const result = build(held, places('A', 'D'), { maxRows });
    expect(lines(result.rows)).toEqual(expected);
    expect(result.limited).toBe(limited);
  });

  test('tasks that split and rejoin many times, all open everywhere, stop at it', () => {
    const diamonds = Array.from({ length: 20 }, (_, i) => i);
    const names = [...diamonds.flatMap((i) => [`top${String(i)}`, `left${String(i)}`, `right${String(i)}`]), 'top20'];
    const links = diamonds.flatMap((i) =>
      ['left', 'right'].flatMap((side) => [link(`top${String(i)}`, `${side}${String(i)}`), link(`${side}${String(i)}`, `top${String(i + 1)}`)]),
    );
    const many = all(
      names.map((id) => t(id)),
      links,
    );
    const shape = treeShape(many, 'after');
    const start = performance.now();
    const { rows, limited } = treeRows(many, shape, { places: names.map((id) => [id]), everywhere: true });
    expect(performance.now() - start).toBeLessThan(500);
    expect(rows.length).toBeLessThanOrEqual(MAX_TREE_ROWS + 1);
    expect(rows.length).toBeGreaterThan(MAX_TREE_ROWS - 10);
    expect(limited).toBe(true);
  });

  test("roots don't count", () => {
    const { rows, limited } = build(
      all(
        Array.from({ length: 6000 }, (_, i) => t(`t${String(i)}`)),
        [],
      ),
      [],
    );
    expect(rows).toHaveLength(6000);
    expect(limited).toBe(false);
  });
});

describe('big trees', () => {
  test('a chain thousands long', () => {
    const { tasks, links } = chain(6000);
    const long = all(
      tasks.map(({ id }) => t(id)),
      links,
    );
    expect(draw(long, [])).toEqual(['t0 +5999']);
    const { rows } = build(
      long,
      tasks.slice(0, MAX_OPEN_PLACES).map(({ id }) => [id]),
      { everywhere: true },
    );
    expect(rows).toHaveLength(MAX_OPEN_PLACES + 1);
    expect(rows.at(-1)).toMatchObject({ state: 'folded', inside: 5999 - MAX_OPEN_PLACES });
  });

  test('2,000 tasks and 3,000 links with 500 branches open', () => {
    const rand = random(12);
    const size = 2000;
    const tasks = Array.from({ length: size }, (_, i) => t(`t${String(i)}`));
    // Each goes to a later task, so there are no loops.
    const links = Array.from({ length: 3000 }, (_, i) => {
      const from = Math.floor(rand() * (size - 1));
      const to = from + 1 + Math.floor(rand() * Math.min(200, size - 1 - from));
      return link(`t${String(from)}`, `t${String(to)}`, { id: `l${String(i)}` });
    });
    const from = input(tasks, links);
    // The first 500 folded rows, then those inside them, until 500 are open.
    let stored: TreePlace[] = [];
    while (stored.length < MAX_OPEN_PLACES) {
      const folded = build(treeTasks(from, 'all', view()), stored).rows.filter((row) => row.state === 'folded');
      expect(folded).not.toEqual([]);
      stored = [...stored, ...folded.slice(0, 50).map((row) => row.place)];
    }
    const start = performance.now();
    const { rows } = build(treeTasks(from, 'all', view()), stored);
    const took = performance.now() - start;
    expect(rows.filter((row) => row.state === 'open')).toHaveLength(MAX_OPEN_PLACES);
    expect(took).toBeLessThan(500);
  });
});

describe('isHiddenHere', () => {
  const from = input([t('Buy paint', DUE_TODAY), t('Paint fence', DUE_TODAY), t('blocker'), t('blocked', DUE_TODAY)], [link('Buy paint', 'Paint fence'), link('blocker', 'blocked')]);

  test('a blocked task that the tree has under another is hidden on List, and not on Tree', () => {
    expect(isHiddenHere(from, 'today', today, 'Paint fence', 'list')).toBe(true);
    expect(isHiddenHere(from, 'today', today, 'Paint fence', 'tree')).toBe(false);
  });

  test("on Tree, one that the preset has and the tree doesn't is hidden", () => {
    expect(isHiddenHere(from, 'today', today, 'blocked', 'tree')).toBe(true);
    expect(isHiddenHere(from, 'today', today, 'blocker', 'tree')).toBe(false);
    expect(isHiddenHere(from, 'today', today, 'unknown', 'tree')).toBe(false);
  });
});

describe('any graph', () => {
  /** 12 tasks and 20 links in any direction, so some are in loops. About half are in Home, a quarter completed. */
  function randomInput(seed: number): PresetInput {
    const rand = random(seed);
    const size = 12;
    const tasks = Array.from({ length: size }, (_, i) => t(`t${String(i)}`, { listId: rand() < 0.5 ? 'Home' : 'Work', ...(rand() < 0.25 ? DONE : {}) }));
    const pick = () => `t${String(Math.floor(rand() * size))}`;
    const links = Array.from({ length: 20 }, (_, i) => link(pick(), pick(), { id: `l${String(i)}`, kind: rand() < 0.8 ? 'hard' : 'soft' }));
    return input(
      tasks,
      links.filter((l) => l.prerequisiteId !== l.postrequisiteId),
    );
  }

  const cases = Array.from({ length: 200 }, (_, seed) => {
    const from = randomInput(seed);
    // The list's filter leaves half of them out, and Next up is on in every other one.
    const opts: Partial<PresetView> = { filterLists: ['Home'], showBlocked: seed % 2 === 0 };
    return { seed, nextUpOn: opts.showBlocked === false, held: treeTasks(from, 'all', view(opts)), withoutCompleted: treeTasks(from, 'all', view({ ...opts, showCompleted: false })) };
  });
  const directions = ['after', 'before'] as const;

  test('the graphs have connecting tasks and loops', () => {
    expect(cases.filter(({ held }) => held.connecting.size > 0).length).toBeGreaterThan(20);
    expect(cases.filter(({ held }) => held.alwaysRoots.size > 0).length).toBeGreaterThan(20);
  });

  test.each(directions)('the roots lead to exactly the tasks held, %s', (direction) => {
    for (const { seed, held } of cases) {
      const { roots, children } = treeShape(held, direction);
      const reached = new Set(roots);
      for (const id of reached) for (const child of children.get(id) ?? []) reached.add(child);
      expect([...reached].sort(), `seed ${String(seed)}`).toEqual(ids(held).sort());
    }
  });

  test.each(directions)('no incomplete task is under a completed one, %s', (direction) => {
    for (const { seed, held } of cases) {
      const open = new Set(held.tasks.filter((task) => task.completedAt === null).map((task) => task.id));
      const wrong = [...treeShape(held, direction).parents].filter(([id, parents]) => open.has(id) && parents.some((parent) => !open.has(parent)));
      expect(wrong, `seed ${String(seed)}`).toEqual([]);
    }
  });

  test.each(directions)('showing completed tasks moves no incomplete one, %s', (direction) => {
    const incomplete = (held: TreeTasks) => {
      const { parents, roots } = treeShape(held, direction);
      return held.tasks.filter((task) => task.completedAt === null).map(({ id }) => ({ id, parents: parents.get(id), root: roots.includes(id) }));
    };
    for (const { seed, held, withoutCompleted } of cases) {
      expect(incomplete(held), `seed ${String(seed)}`).toEqual(incomplete(withoutCompleted));
    }
  });

  test('with Next up on, every incomplete root can be done now', () => {
    for (const { seed, held } of cases.filter((c) => c.nextUpOn)) {
      const open = new Set(held.tasks.filter((task) => task.completedAt === null).map((task) => task.id));
      const wrong = treeShape(held, 'after').roots.filter((id) => open.has(id) && !held.nextUp.has(id));
      expect(wrong, `seed ${String(seed)}`).toEqual([]);
    }
  });

  test.each(directions)('every connecting task is under a task held and has one under it, %s', (direction) => {
    for (const { seed, held } of cases) {
      const { parents, children } = treeShape(held, direction);
      const wrong = [...held.connecting].filter((id) => !parents.has(id) || !children.has(id));
      expect(wrong, `seed ${String(seed)}`).toEqual([]);
    }
  });

  /** Every place that can be open, found by opening what is folded until nothing is. */
  function everyPlace(held: TreeTasks, direction: TreeDirection): TreePlace[] {
    const stored: TreePlace[] = [];
    for (;;) {
      const folded = build(held, stored, { direction }).rows.filter((row) => row.state === 'folded');
      if (folded.length === 0) return stored;
      stored.push(...folded.map((row) => row.place));
    }
  }

  test.each(directions)('with every place open, the rows are the whole tree, %s', (direction) => {
    for (const { seed, held } of cases) {
      const rows = build(held, everyPlace(held, direction), { direction }).rows.map((row) => '  '.repeat(row.place.length - 1) + row.taskId);
      expect(rows, `seed ${String(seed)}`).toEqual(outline(held, direction));
    }
  });

  test.each(directions)('a folded row counts the tasks under it, %s', (direction) => {
    for (const { seed, held } of cases) {
      const whole = build(held, everyPlace(held, direction), { direction }).rows;
      for (const row of build(held, [], { direction }).rows) {
        const inside = new Set(whole.filter(({ place }) => place.length > 1 && place[0] === row.taskId).map((r) => r.taskId));
        expect(row.inside, `seed ${String(seed)}, ${row.taskId}`).toBe(inside.size);
      }
    }
  });

  test.each([
    ['in that place', false],
    ['everywhere', true],
  ])('folding any open row folds it, also through places stored before tasks were hidden: %s', (_, everywhere) => {
    for (const { seed, held, withoutCompleted } of cases) {
      const stored = everyPlace(held, 'after');
      const shape = treeShape(withoutCompleted, 'after');
      for (const row of treeRows(withoutCompleted, shape, { places: stored, everywhere }).rows) {
        if (row.state !== 'open') continue;
        const left = foldPlace(shape, { places: stored, everywhere }, row.place);
        const after = treeRows(withoutCompleted, shape, { places: left, everywhere }).rows;
        expect(after.find(({ place }) => place.join('/') === row.place.join('/'))?.state, `seed ${String(seed)}`).toBe('folded');
      }
    }
  });
});
