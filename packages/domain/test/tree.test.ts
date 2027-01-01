import { describe, expect, test } from 'vitest';
import type { CreatedTask, Id, Link } from '../src/model.ts';
import type { PresetInput } from '../src/presets.ts';
import { DEFAULT_PRESET_VIEW, defaultPresetView, type PresetView } from '../src/settings.ts';
import { isHiddenHere, treeShape, treeTasks, type TreeDirection, type TreeTasks } from '../src/tree.ts';
import { created, link, list, random } from './fixtures.ts';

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
    return { seed, held: treeTasks(from, 'all', view(opts)), withoutCompleted: treeTasks(from, 'all', view({ ...opts, showCompleted: false })) };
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
});
