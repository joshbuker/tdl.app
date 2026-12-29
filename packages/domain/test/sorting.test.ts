import { describe, expect, test } from 'vitest';
import { buildGraph } from '../src/graph/graph.ts';
import type { CreatedTask, Link } from '../src/model.ts';
import { presetTasks, upcomingTasks, type PresetInput } from '../src/presets.ts';
import { taskDates } from '../src/scheduling.ts';
import { DEFAULT_PRESET_VIEW, defaultPresetView, type PresetView, type Sort } from '../src/settings.ts';
import { taskSorter } from '../src/sorting.ts';
import { created, link, list } from './fixtures.ts';

// It is noon on Wednesday 2026-11-18 in London.
const NOW = '2026-11-18T12:00:00Z';
const LONDON = 'Europe/London';

const t = (id: string, { createdAt = '2026-01-01T00:00:00Z', ...opts }: Partial<CreatedTask> = {}): CreatedTask => created(id, createdAt, { listId: 'Inbox', ...opts });
const at = (day: string, time: string, zone = LONDON, offset = '+00:00') => `${day}T${time}${offset}[${zone}]`;
const asc = (by: Sort['by']): Sort => ({ by, direction: 'asc' });
const desc = (by: Sort['by']): Sort => ({ by, direction: 'desc' });

function sorter(tasks: CreatedTask[], sorts: Sort[], links: Link[] = [], timeZone = LONDON) {
  const graph = buildGraph(tasks, links);
  return taskSorter(sorts, { graph, dates: taskDates(graph, { timeZone, now: Temporal.Instant.from(NOW) }), timeZone });
}
/** The IDs of the tasks, given in display order, in the order of the sorts. */
const sorted = (tasks: CreatedTask[], sorts: Sort[], links: Link[] = [], timeZone = LONDON): string[] =>
  sorter(tasks, sorts, links, timeZone)(tasks).map((task) => task.id);

describe('sorting by one thing', () => {
  // "tie 1" is given before "tie 2", which has the same value; "none" has no value.
  test.each<{ by: Sort['by']; tasks: CreatedTask[]; links?: Link[]; asc: string[]; desc: string[] }>([
    {
      by: 'highPriority',
      tasks: [t('later', { prioritizeDate: '2026-11-19' }), t('tie 1', { prioritizeDate: '2026-11-17' }), t('none'), t('tie 2', { prioritizeDate: '2026-11-01' })],
      asc: ['later', 'none', 'tie 1', 'tie 2'],
      desc: ['tie 1', 'tie 2', 'later', 'none'],
    },
    {
      by: 'effectiveDeadline',
      tasks: [t('none'), t('late', { deadline: '2026-11-27' }), t('tie 1', { deadline: '2026-11-30' }), t('after', { deadline: '2026-11-20' }), t('tie 2', { deadline: '2026-11-20' })],
      links: [link('tie 1', 'after')],
      asc: ['tie 1', 'after', 'tie 2', 'late', 'none'],
      desc: ['late', 'tie 1', 'after', 'tie 2', 'none'],
    },
    {
      by: 'blocksDirectly',
      tasks: [t('tie 1'), t('one'), t('tie 2'), t('two')],
      links: [link('one', 'two'), link('two', 'tie 1'), link('two', 'tie 2')],
      asc: ['tie 1', 'tie 2', 'one', 'two'],
      desc: ['two', 'one', 'tie 1', 'tie 2'],
    },
    {
      by: 'blocksTotal',
      tasks: [t('tie 1'), t('two'), t('tie 2'), t('three')],
      links: [link('three', 'two'), link('two', 'tie 1'), link('two', 'tie 2')],
      asc: ['tie 1', 'tie 2', 'two', 'three'],
      desc: ['three', 'two', 'tie 1', 'tie 2'],
    },
    {
      by: 'title',
      tasks: [t('b', { title: 'Mow lawn' }), t('tie 1', { title: 'Buy milk' }), t('tie 2', { title: 'Buy milk' })],
      asc: ['tie 1', 'tie 2', 'b'],
      desc: ['b', 'tie 1', 'tie 2'],
    },
    {
      by: 'schedule',
      tasks: [t('none'), t('late', { schedule: '2026-11-21' }), t('tie 1', { schedule: '2026-11-19' }), t('tie 2', { schedule: '2026-11-19' })],
      asc: ['tie 1', 'tie 2', 'late', 'none'],
      desc: ['late', 'tie 1', 'tie 2', 'none'],
    },
    {
      by: 'deadline',
      // An implied deadline isn't the task's own.
      tasks: [t('none'), t('late', { deadline: '2026-11-21' }), t('tie 1', { deadline: '2026-11-19' }), t('tie 2', { deadline: '2026-11-19' })],
      links: [link('none', 'tie 1')],
      asc: ['tie 1', 'tie 2', 'late', 'none'],
      desc: ['late', 'tie 1', 'tie 2', 'none'],
    },
    {
      by: 'prioritizeDate',
      tasks: [t('none'), t('late', { prioritizeDate: '2026-11-21' }), t('tie 1', { prioritizeDate: '2026-11-10' }), t('tie 2', { prioritizeDate: '2026-11-10' })],
      links: [link('none', 'tie 1')],
      asc: ['tie 1', 'tie 2', 'late', 'none'],
      desc: ['late', 'tie 1', 'tie 2', 'none'],
    },
    {
      by: 'createdAt',
      tasks: [t('late', { createdAt: '2026-03-01T00:00:00.000Z' }), t('tie 1', { createdAt: '2026-02-01T00:00:00.000Z' }), t('tie 2', { createdAt: '2026-02-01T00:00:00.000Z' })],
      asc: ['tie 1', 'tie 2', 'late'],
      desc: ['late', 'tie 1', 'tie 2'],
    },
    {
      by: 'completedAt',
      // The same moment can be stored with and without a fraction. Only incomplete tasks have no value, and they come first.
      tasks: [t('none 1'), t('none 2'), t('late', { completedAt: '2026-11-02T00:00:00.500Z' }), t('tie 1', { completedAt: '2026-11-02T00:00:00Z' }), t('tie 2', { completedAt: '2026-11-02T00:00:00.000Z' })],
      asc: ['none 1', 'none 2', 'tie 1', 'tie 2', 'late'],
      desc: ['none 1', 'none 2', 'late', 'tie 1', 'tie 2'],
    },
  ])('$by goes both ways, with ties as given and tasks without it last', ({ by, tasks, links, ...expected }) => {
    expect(sorted(tasks, [asc(by)], links)).toEqual(expected.asc);
    expect(sorted(tasks, [desc(by)], links)).toEqual(expected.desc);
  });

  test('no sorts keep the order given, and the tasks given are left as they were', () => {
    const tasks = [t('b'), t('a')];
    expect(sorted(tasks, [])).toEqual(['b', 'a']);
    expect(sorted(tasks, [asc('title')])).toEqual(['a', 'b']);
    expect(tasks.map((task) => task.id)).toEqual(['b', 'a']);
  });

  test('a later sort breaks the ties of those before it', () => {
    const tasks = [t('c', { deadline: '2026-11-20' }), t('a', { deadline: '2026-11-21' }), t('b', { deadline: '2026-11-20' })];
    expect(sorted(tasks, [asc('deadline'), asc('title')])).toEqual(['b', 'c', 'a']);
    expect(sorted(tasks, [asc('title'), asc('deadline')])).toEqual(['a', 'b', 'c']);
  });
});

describe('sorting by dates', () => {
  test.each(['deadline', 'effectiveDeadline'] as const)('a %s without a time is the end of its day', (by) => {
    const tasks = [t('next day', { deadline: at('2026-11-20', '00:01') }), t('all day', { deadline: '2026-11-19' }), t('timed', { deadline: at('2026-11-19', '23:59') })];
    expect(sorted(tasks, [asc(by)])).toEqual(['timed', 'all day', 'next day']);
    expect(sorted(tasks, [desc(by)])).toEqual(['next day', 'all day', 'timed']);
  });

  test('a prioritize date without a time is the start of its day', () => {
    const tasks = [t('timed', { prioritizeDate: at('2026-11-19', '00:01') }), t('all day', { prioritizeDate: '2026-11-19' }), t('day before', { prioritizeDate: at('2026-11-18', '23:59') })];
    expect(sorted(tasks, [asc('prioritizeDate')])).toEqual(['day before', 'all day', 'timed']);
  });

  test('a schedule goes by day, then time, with tasks without a time last in their day either way', () => {
    const tasks = [
      t('19', { schedule: '2026-11-19' }),
      t('20', { schedule: '2026-11-20' }),
      t('19 15:00', { schedule: at('2026-11-19', '15:00') }),
      t('20 08:00', { schedule: at('2026-11-20', '08:00') }),
      t('none'),
      t('19 09:00', { schedule: at('2026-11-19', '09:00') }),
    ];
    expect(sorted(tasks, [asc('schedule')])).toEqual(['19 09:00', '19 15:00', '19', '20 08:00', '20', 'none']);
    expect(sorted(tasks, [desc('schedule')])).toEqual(['20 08:00', '20', '19 15:00', '19 09:00', '19', 'none']);
  });

  test('a schedule in the hour that the clocks repeat goes by the moment, not the time shown', () => {
    // On 2026-10-25 in London, 01:45 summer time is half an hour before 01:15 winter time.
    const tasks = [t('all day', { schedule: '2026-10-25' }), t('second 01:15', { schedule: at('2026-10-25', '01:15') }), t('first 01:45', { schedule: at('2026-10-25', '01:45', LONDON, '+01:00') })];
    expect(sorted(tasks, [asc('schedule')])).toEqual(['first 01:45', 'second 01:15', 'all day']);
    expect(sorted(tasks, [desc('schedule')])).toEqual(['second 01:15', 'first 01:45', 'all day']);
  });

  test("dates are read in the account's zone", () => {
    // 20:00 on the 19th in London is 05:00 on the 20th in Tokyo.
    const evening = at('2026-11-19', '20:00');
    const schedules = [t('19', { schedule: '2026-11-19' }), t('evening', { schedule: evening })];
    expect(sorted(schedules, [asc('schedule')])).toEqual(['evening', '19']);
    expect(sorted(schedules, [asc('schedule')], [], 'Asia/Tokyo')).toEqual(['19', 'evening']);
    const deadlines = [t('19', { deadline: '2026-11-19' }), t('evening', { deadline: evening })];
    expect(sorted(deadlines, [asc('deadline')])).toEqual(['evening', '19']);
    expect(sorted(deadlines, [asc('deadline')], [], 'Asia/Tokyo')).toEqual(['19', 'evening']);
  });
});

describe('sorting by title', () => {
  const titles = (...all: string[]) => sorted(all.map((title) => t(title)), [asc('title')]);

  test('counts numbers as numbers', () => {
    expect(titles('Step 10', 'Step 2')).toEqual(['Step 2', 'Step 10']);
  });

  test('ignores case and accents', () => {
    expect(titles('Banana', 'apple')).toEqual(['apple', 'Banana']);
    expect(titles('Zoe', 'Émile', 'Emile', 'Eric')).toEqual(['Émile', 'Emile', 'Eric', 'Zoe']);
    // Equal, so the next sort decides.
    const same = [t('late', { title: 'Émile', deadline: '2026-11-21' }), t('early', { title: 'emile', deadline: '2026-11-20' })];
    expect(sorted(same, [asc('title'), asc('deadline')])).toEqual(['early', 'late']);
  });
});

describe('sorting completed tasks', () => {
  const done = (id: string, opts: Partial<CreatedTask> = {}) => t(id, { completedAt: '2026-11-18T09:00:00Z', ...opts });

  test('they come after the incomplete ones, sorted among themselves', () => {
    const tasks = [done('d'), t('c'), done('a'), t('b')];
    expect(sorted(tasks, [asc('title')])).toEqual(['b', 'c', 'a', 'd']);
    expect(sorted(tasks, [desc('title')])).toEqual(['c', 'b', 'd', 'a']);
    expect(sorted(tasks, [])).toEqual(['c', 'b', 'd', 'a']);
  });

  test('computed sorts leave them in the order given', () => {
    const tasks = [
      t('open'),
      done('late', { deadline: '2026-11-21', prioritizeDate: '2026-11-21' }),
      done('early', { deadline: '2026-11-01', prioritizeDate: '2026-11-01' }),
      done('none'),
    ];
    const links = [link('early', 'open'), link('none', 'open')];
    for (const by of ['highPriority', 'effectiveDeadline', 'blocksDirectly', 'blocksTotal'] as const) {
      for (const sort of [asc(by), desc(by)]) expect(sorted(tasks, [sort], links)).toEqual(['open', 'late', 'early', 'none']);
    }
    // Their own deadline still counts.
    expect(sorted(tasks, [asc('deadline')], links)).toEqual(['open', 'early', 'late', 'none']);
  });
});

describe('what a task blocks', () => {
  /** The order by each count, most first. "x" blocks nothing and "one" blocks one task, so each place shows a count. */
  const order = (tasks: CreatedTask[], links: Link[], by: Sort['by']) =>
    sorted([t('x'), t('one'), ...tasks, t('end')], [desc(by)], [link('one', 'end'), ...links]).filter((id) => ['x', 'one', 'a'].includes(id));
  const zero = ['one', 'x', 'a'];
  const one = ['one', 'a', 'x'];
  const two = ['a', 'one', 'x'];

  test('soft links and completed tasks do not count', () => {
    for (const by of ['blocksDirectly', 'blocksTotal'] as const) {
      expect(order([t('a'), t('b')], [link('a', 'b', { kind: 'soft' })], by)).toEqual(zero);
      expect(order([t('a'), t('b', { completedAt: '2026-11-01T00:00:00Z' })], [link('a', 'b')], by)).toEqual(zero);
    }
  });

  test("a loop's links do not count, and other links of its tasks do", () => {
    const loop = [link('a', 'b'), link('b', 'a')];
    for (const by of ['blocksDirectly', 'blocksTotal'] as const) {
      expect(order([t('a'), t('b')], loop, by)).toEqual(zero);
      expect(order([t('a'), t('b'), t('c')], [...loop, link('a', 'c')], by)).toEqual(one);
    }
  });

  test('each task counts once, however many ways lead to it', () => {
    const twice = [link('a', 'b'), link('a', 'b', { id: 'again' })];
    expect(order([t('a'), t('b')], twice, 'blocksDirectly')).toEqual(one);
    expect(order([t('a'), t('b')], twice, 'blocksTotal')).toEqual(one);
    // "a" blocks b, c and d, so it ties with "three" and stays after it.
    const diamond = [link('a', 'b'), link('a', 'c'), link('b', 'd'), link('c', 'd')];
    const three = [link('three', 'p'), link('p', 'q'), link('q', 'r')];
    const all = [t('three'), t('p'), t('q'), t('r'), t('a'), t('b'), t('c'), t('d')];
    expect(sorted(all, [desc('blocksTotal')], [...diamond, ...three]).slice(0, 2)).toEqual(['three', 'a']);
  });

  test('a chain counts in total, and stops at a completed task', () => {
    const chain = [link('a', 'b'), link('b', 'c')];
    expect(order([t('a'), t('b'), t('c')], chain, 'blocksDirectly')).toEqual(one);
    expect(order([t('a'), t('b'), t('c')], chain, 'blocksTotal')).toEqual(two);
    expect(order([t('a'), t('b', { completedAt: '2026-11-01T00:00:00Z' }), t('c')], chain, 'blocksTotal')).toEqual(zero);
  });

  test("a sorter counts from the whole graph, whichever tasks it is given", () => {
    const tasks = [t('x'), t('a'), t('b')];
    const sort = sorter(tasks, [desc('blocksTotal')], [link('a', 'b')]);
    expect(sort(tasks.slice(0, 2)).map((task) => task.id)).toEqual(['a', 'x']);
    expect(sort(tasks).map((task) => task.id)).toEqual(['a', 'x', 'b']);
  });
});

const lists = new Map([list('Inbox', 'alice'), list('Secret', 'bob')].map((l) => [l.id, l]));
const input = (tasks: CreatedTask[], links: Link[] = []): PresetInput => ({
  access: { lists, tasks: new Map(tasks.map((task) => [task.id, task])), grants: [] },
  lists,
  tasks,
  links,
  userId: 'alice',
  defaultListId: 'Inbox',
  timeZone: LONDON,
  now: Temporal.Instant.from(NOW),
});
const view = (opts: Partial<PresetView> = {}): PresetView => ({ ...DEFAULT_PRESET_VIEW, showCompleted: true, ...opts });

describe('a sorted preset', () => {
  const all = (tasks: CreatedTask[], opts: Partial<PresetView>, links: Link[] = []) =>
    presetTasks(input(tasks, links), 'all', view(opts)).tasks.map((task) => task.id);

  test('without sorts shows tasks as they were added, completed ones last', () => {
    const tasks = [
      t('done', { createdAt: '2026-01-01T00:00:00Z', completedAt: '2026-11-01T00:00:00Z' }),
      t('b', { createdAt: '2026-01-02T00:00:00Z' }),
      t('a', { createdAt: '2026-01-03T00:00:00Z' }),
    ];
    expect(all(tasks, {})).toEqual(['b', 'a', 'done']);
    expect(all(tasks, { sorts: [asc('title')] })).toEqual(['a', 'b', 'done']);
  });

  test('ties stay in the order tasks were added, not the order they came in', () => {
    const tasks = [t('a', { title: 'Same', createdAt: '2026-01-02T00:00:00Z' }), t('b', { title: 'Same', createdAt: '2026-01-01T00:00:00Z' })];
    expect(all(tasks, { sorts: [asc('title')] })).toEqual(['b', 'a']);
  });

  test("a task the user can't see isn't counted among what a task blocks", () => {
    const tasks = [t('a'), t('b'), t('c'), t('secret', { listId: 'Secret' })];
    const links = [link('b', 'secret')];
    expect(all(tasks, { sorts: [desc('blocksTotal')] }, links)).toEqual(['a', 'b', 'c']);
    expect(all(tasks, { sorts: [desc('blocksTotal')] }, [...links, link('c', 'a')])).toEqual(['c', 'a', 'b']);
  });

  test('a task that a filter hides is still counted', () => {
    const tasks = [t('a'), t('b'), t('blocked')];
    expect(all(tasks, { showBlocked: false, sorts: [desc('blocksDirectly')] }, [link('b', 'blocked')])).toEqual(['b', 'a']);
  });

  test("Today's own sorts leave its completed tasks in the order they were completed", () => {
    const tasks = [
      t('done later', { completedAt: '2026-11-18T10:00:00Z', deadline: '2026-11-01' }),
      t('due', { deadline: '2026-11-18' }),
      t('done earlier', { completedAt: '2026-11-18T09:00:00Z' }),
      t('overdue', { deadline: '2026-11-17' }),
    ];
    const today = presetTasks(input(tasks), 'today', { ...defaultPresetView('today'), showCompleted: true });
    expect(today.tasks.map((task) => task.id)).toEqual(['overdue', 'due', 'done earlier', 'done later']);
  });
});

describe('sorting Upcoming', () => {
  const tasks = [
    t('c', { schedule: '2026-11-19' }),
    t('d', { schedule: at('2026-11-19', '15:00') }),
    t('b', { deadline: '2026-11-19' }),
    t('e', { schedule: at('2026-11-19', '09:00') }),
    t('a', { schedule: '2026-11-20' }),
    t('done', { schedule: at('2026-11-19', '08:00'), completedAt: '2026-11-18T09:00:00Z' }),
  ];
  const days = (sorts: Sort[], from = tasks) =>
    upcomingTasks(input(from), view({ sorts })).days.map((day) => [day.date.toString(), day.entries.map((e) => (e.asDeadline ? `${e.task.id}!` : e.task.id))]);

  test('without sorts, times come first and completed tasks last in each day', () => {
    expect(days([])).toEqual([['2026-11-19', ['e', 'd', 'b!', 'c', 'done']], ['2026-11-20', ['a']]]);
  });

  test('keeps its days, and orders each by the sorts', () => {
    expect(days([asc('title')])).toEqual([['2026-11-19', ['b!', 'c', 'd', 'e', 'done']], ['2026-11-20', ['a']]]);
    expect(days([desc('title')])).toEqual([['2026-11-19', ['e', 'd', 'c', 'b!', 'done']], ['2026-11-20', ['a']]]);
  });

  test('ties keep times first', () => {
    const same = tasks.map((task) => ({ ...task, title: 'Same' }));
    expect(days([asc('title')], same)).toEqual(days([]));
  });

  test('by schedule, latest first turns the times round, not the days', () => {
    expect(days([desc('schedule')])).toEqual([['2026-11-19', ['d', 'e', 'c', 'b!', 'done']], ['2026-11-20', ['a']]]);
  });
});
