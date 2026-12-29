import { describe, expect, test } from 'vitest';
import type { AccessData } from '../src/access/resolver.ts';
import { DEFAULT_PRESET_VIEW, type PresetView } from '../src/settings.ts';
import { listIdOfPreset, listPresetId, presetTasks, spansLists, upcomingTasks, type PresetInput } from '../src/presets.ts';
import { created, grant, link, list, task } from './fixtures.ts';

// Completed tasks shown unless a test hides them, whatever the default (which hides them).
const view = (opts: Partial<PresetView> = {}): PresetView => ({ ...DEFAULT_PRESET_VIEW, showCompleted: true, ...opts });

// Today is Wednesday 2026-11-18 in London.
const NOW = '2026-11-18T12:00:00Z';

const tasks = [
  created('Buy milk', '2026-01-01T00:00:00Z', { listId: 'Inbox' }),
  created('Paint fence', '2026-01-02T00:00:00Z', { listId: 'House' }),
  created('Mow lawn', '2026-01-03T00:00:00Z', { listId: 'Garden' }),
  created('Buy paint', '2026-01-04T00:00:00Z', { listId: 'Garden' }),
];
const lists = [list('Inbox', 'alice'), list('Garden', 'alice'), list('House', 'bob')];

function input(opts: { grants?: AccessData['grants']; tasks?: PresetInput['tasks']; links?: PresetInput['links'] } = {}): PresetInput {
  const all = [...(opts.tasks ?? tasks)];
  return {
    access: { lists: new Map(lists.map((l) => [l.id, l])), tasks: new Map(all.map((t) => [t.id, t])), grants: opts.grants ?? [] },
    lists: new Map(lists.map((l) => [l.id, l])),
    tasks: all,
    links: opts.links ?? [],
    userId: 'alice',
    defaultListId: 'Inbox',
    timeZone: 'Europe/London',
    now: Temporal.Instant.from(NOW),
  };
}

const ids = (r: { tasks: { id: string }[] }) => r.tasks.map((t) => t.id);

describe('presetTasks', () => {
  test('inbox is the tasks in the default list', () => {
    expect(ids(presetTasks(input(), 'inbox', view()))).toEqual(['Buy milk']);
  });

  test('a list preset is the tasks in that list', () => {
    expect(ids(presetTasks(input(), 'list-Garden', view()))).toEqual(['Mow lawn', 'Buy paint']);
  });

  test('all is every task the user can see', () => {
    // "Paint fence" is in bob's list, with no grant for alice
    expect(ids(presetTasks(input(), 'all', view()))).toEqual(['Buy milk', 'Mow lawn', 'Buy paint']);
    const withGrant = input({ grants: [grant('alice', 'list', 'House')] });
    expect(ids(presetTasks(withGrant, 'all', view()))).toEqual(['Buy milk', 'Paint fence', 'Mow lawn', 'Buy paint']);
  });

  test("shared is tasks with a task grant whose list the user can't see", () => {
    const shared = input({ grants: [grant('alice', 'task', 'Paint fence'), grant('alice', 'task', 'Mow lawn')] });
    expect(ids(presetTasks(shared, 'shared', view()))).toEqual(['Paint fence']);
  });

  test('shared leaves out a task whose list the user can see through a list grant', () => {
    const shared = input({ grants: [grant('alice', 'list', 'House'), grant('alice', 'task', 'Paint fence')] });
    expect(ids(presetTasks(shared, 'shared', view()))).toEqual([]);
  });

  test("shared leaves out other people's task grants", () => {
    const shared = input({ grants: [grant('carol', 'task', 'Paint fence')] });
    expect(ids(presetTasks(shared, 'shared', view()))).toEqual([]);
  });

  test('showCompleted false hides completed tasks and counts them', () => {
    const withDone = [...tasks, created('Old', '2026-01-05T00:00:00Z', { listId: 'Inbox', completedAt: '2026-02-01T00:00:00Z' })];
    const result = presetTasks(input({ tasks: withDone }), 'inbox', view({ showCompleted: false }));
    expect(ids(result)).toEqual(['Buy milk']);
    expect(result.hiddenCount).toBe(1);
    expect(presetTasks(input({ tasks: withDone }), 'inbox', view()).hiddenCount).toBe(0);
  });

  test('returns which tasks are next up, for the rows to mark', () => {
    const result = presetTasks(input({ links: [link('Buy paint', 'Mow lawn')] }), 'list-Garden', view());
    expect([...result.nextUp].sort()).toEqual(['Buy milk', 'Buy paint']);
  });

  test('showBlocked false hides a task with an incomplete hard prerequisite', () => {
    const blocked = input({ links: [link('Buy paint', 'Mow lawn')] });
    const result = presetTasks(blocked, 'list-Garden', view({ showBlocked: false }));
    expect(ids(result)).toEqual(['Buy paint']);
    expect(result.hiddenCount).toBe(1);
  });

  test("a soft prerequisite doesn't block", () => {
    const soft = input({ links: [link('Buy paint', 'Mow lawn', { kind: 'soft' })] });
    expect(ids(presetTasks(soft, 'list-Garden', view({ showBlocked: false })))).toEqual(['Mow lawn', 'Buy paint']);
  });

  test('a completed prerequisite no longer blocks', () => {
    const done = [tasks[2] as (typeof tasks)[number], { ...(tasks[3] as (typeof tasks)[number]), completedAt: '2026-02-01T00:00:00Z' }];
    const result = presetTasks(input({ tasks: done, links: [link('Buy paint', 'Mow lawn')] }), 'list-Garden', view({ showBlocked: false }));
    expect(ids(result)).toEqual(['Mow lawn', 'Buy paint']);
    expect(result.hiddenCount).toBe(0);
  });

  test('a completed task is not counted as blocked', () => {
    const doneBlocked = [
      tasks[2] as (typeof tasks)[number],
      { ...(tasks[3] as (typeof tasks)[number]), completedAt: '2026-02-01T00:00:00Z' },
    ];
    const result = presetTasks(input({ tasks: doneBlocked, links: [link('Mow lawn', 'Buy paint')] }), 'list-Garden', view({ showBlocked: false }));
    expect(ids(result)).toEqual(['Mow lawn', 'Buy paint']);
  });

  test('a task counted as hidden for both reasons is counted once', () => {
    const t = [
      created('A', '2026-01-01T00:00:00Z', { listId: 'Garden' }),
      created('B', '2026-01-02T00:00:00Z', { listId: 'Garden', completedAt: '2026-02-01T00:00:00Z' }),
    ];
    const result = presetTasks(input({ tasks: t, links: [link('A', 'B')] }), 'list-Garden', view({ showCompleted: false, showBlocked: false }));
    expect(ids(result)).toEqual(['A']);
    expect(result.hiddenCount).toBe(1);
  });

  test('orders incomplete tasks first, then by creation time, then ID', () => {
    const t = [
      created('b', '2026-01-02T00:00:00Z', { listId: 'Inbox' }),
      created('done', '2026-01-01T00:00:00Z', { listId: 'Inbox', completedAt: '2026-02-01T00:00:00Z' }),
      created('c', '2026-01-02T00:00:00Z', { listId: 'Inbox' }),
      created('a', '2026-01-03T00:00:00Z', { listId: 'Inbox' }),
    ];
    expect(ids(presetTasks(input({ tasks: t }), 'inbox', view()))).toEqual(['b', 'c', 'a', 'done']);
  });
});

describe('preset IDs', () => {
  test('listPresetId and listIdOfPreset round-trip', () => {
    expect(listPresetId('abc')).toBe('list-abc');
    expect(listIdOfPreset('list-abc')).toBe('abc');
  });

  test('built-in presets have no list', () => {
    expect(listIdOfPreset('inbox')).toBeNull();
    expect(listIdOfPreset('all')).toBeNull();
  });
});

describe('spansLists', () => {
  test('is false for one list and for none', () => {
    expect(spansLists([task('a'), task('b')])).toBe(false);
    expect(spansLists([])).toBe(false);
  });

  test('is true for two lists', () => {
    expect(spansLists([task('a'), task('b', { listId: 'M' })])).toBe(true);
  });
});

describe('Today', () => {
  const t = (title: string, opts: Parameters<typeof created>[2] = {}) => created(title, `2026-01-01T00:00:00Z`, { listId: 'Inbox', ...opts });
  const today = (all: ReturnType<typeof t>[], opts: Partial<PresetView> = {}, links: PresetInput['links'] = []) =>
    presetTasks(input({ tasks: all, links }), 'today', view({ showBlocked: true, ...opts }));

  test('includes incomplete tasks scheduled today or earlier', () => {
    const all = [
      t('today', { schedule: '2026-11-18' }),
      t('missed', { schedule: '2026-11-10' }),
      t('later today', { schedule: '2026-11-18T20:00+00:00[Europe/London]' }),
    ];
    expect(ids(today(all)).sort()).toEqual(['later today', 'missed', 'today']);
  });

  test('includes high priority tasks, and tasks with an effective deadline today or earlier, implied included', () => {
    const all = [
      t('flagged', { prioritizeDate: '2026-11-17' }),
      t('due today', { deadline: '2026-11-18' }),
      t('overdue', { deadline: '2026-11-01' }),
      t('prerequisite'),
      t('after', { deadline: '2026-11-18' }),
    ];
    const result = today(all, {}, [link('prerequisite', 'after')]);
    expect(ids(result).sort()).toEqual(['after', 'due today', 'flagged', 'overdue', 'prerequisite']);
    expect(result.dates.get('overdue')?.overdue).toBe(true);
    expect(result.dates.get('flagged')?.highPriority).toBe(true);
    expect(result.dates.get('prerequisite')?.effectiveDeadline).not.toBeNull();
  });

  test('leaves out tasks scheduled tomorrow, tasks without dates and tasks completed before today', () => {
    const all = [
      t('tomorrow', { schedule: '2026-11-19' }),
      t('none'),
      t('due next week', { deadline: '2026-11-25' }),
      t('done', { schedule: '2026-11-18', completedAt: '2026-11-17T09:00:00Z' }),
      t('done overdue', { deadline: '2026-11-01', completedAt: '2026-11-17T09:00:00Z' }),
    ];
    const result = today(all);
    expect(ids(result)).toEqual([]);
    expect(result.hiddenCount).toBe(0);
  });

  test("Today's default view hides blocked tasks, and counts them", () => {
    const all = [t('pre'), t('post', { schedule: '2026-11-18' })];
    const hidden = presetTasks(input({ tasks: all, links: [link('pre', 'post')] }), 'today', { ...DEFAULT_PRESET_VIEW, showBlocked: false });
    expect(ids(hidden)).toEqual([]);
    expect(hidden.hiddenCount).toBe(1);
  });

  test('showLater false hides nothing a deadline or the flag brought in', () => {
    const all = [
      t('deadline', { schedule: '2026-11-25', deadline: '2026-11-18' }),
      t('flagged', { schedule: '2026-11-25', prioritizeDate: '2026-11-01' }),
    ];
    expect(ids(today(all, { showLater: false })).sort()).toEqual(['deadline', 'flagged']);
  });

  test('reads today in the given time zone', () => {
    const all = [t('tomorrow in Tokyo', { schedule: '2026-11-19' })];
    const tokyo = { ...input({ tasks: all }), timeZone: 'Asia/Tokyo', now: Temporal.Instant.from('2026-11-18T14:30:00Z') };
    expect(ids(presetTasks(tokyo, 'today', view({ showBlocked: true })))).toEqual([]);
    expect(ids(presetTasks({ ...tokyo, timeZone: 'Europe/London' }, 'today', view({ showBlocked: true })))).toEqual([]);
    const ahead = { ...tokyo, now: Temporal.Instant.from('2026-11-18T15:30:00Z') };
    expect(ids(presetTasks(ahead, 'today', view({ showBlocked: true })))).toEqual(['tomorrow in Tokyo']);
  });
});

describe('Upcoming', () => {
  const t = (title: string, createdAt: string, opts: Parameters<typeof created>[2] = {}) => created(title, createdAt, { listId: 'Inbox', ...opts });
  const upcoming = (all: ReturnType<typeof t>[], opts: Partial<PresetView> = {}, links: PresetInput['links'] = []) =>
    upcomingTasks(input({ tasks: all, links }), view(opts));
  const flat = (r: ReturnType<typeof upcomingTasks>) => r.days.map((d) => [d.date.toString(), d.entries.map((e) => (e.asDeadline ? `${e.task.id}!` : e.task.id))]);

  test('groups by day, days in order', () => {
    const all = [
      t('c', '2026-01-01T00:00:00Z', { schedule: '2026-11-25' }),
      t('a', '2026-01-02T00:00:00Z', { schedule: '2026-11-19' }),
      t('b', '2026-01-03T00:00:00Z', { schedule: '2026-11-19' }),
      t('today', '2026-01-04T00:00:00Z', { schedule: '2026-11-18' }),
    ];
    expect(flat(upcoming(all))).toEqual([['2026-11-19', ['a', 'b']], ['2026-11-25', ['c']]]);
  });

  test('within a day, timed entries come first by time, then display order', () => {
    const all = [
      t('plain', '2026-01-01T00:00:00Z', { schedule: '2026-11-19' }),
      t('late', '2026-01-02T00:00:00Z', { schedule: '2026-11-19T15:00+00:00[Europe/London]' }),
      t('early', '2026-01-03T00:00:00Z', { schedule: '2026-11-19T09:00+00:00[Europe/London]' }),
    ];
    expect(flat(upcoming(all))).toEqual([['2026-11-19', ['early', 'late', 'plain']]]);
  });

  test('an unscheduled task with its own later deadline is an entry marked as a deadline', () => {
    const all = [t('book', '2026-01-01T00:00:00Z', { deadline: '2026-11-27' })];
    expect(flat(upcoming(all))).toEqual([['2026-11-27', ['book!']]]);
  });

  test('a task scheduled later with its own deadline appears once, under its schedule', () => {
    const all = [t('both', '2026-01-01T00:00:00Z', { schedule: '2026-11-20', deadline: '2026-11-27' })];
    expect(flat(upcoming(all))).toEqual([['2026-11-20', ['both']]]);
  });

  test('an implied deadline never adds an entry', () => {
    const all = [t('pre', '2026-01-01T00:00:00Z'), t('post', '2026-01-02T00:00:00Z', { schedule: '2026-11-18', deadline: '2026-11-27' })];
    expect(flat(upcoming(all, {}, [link('pre', 'post')]))).toEqual([]);
  });

  test('a completed task scheduled later is an entry, hidden by the Completed toggle', () => {
    const all = [t('done', '2026-01-01T00:00:00Z', { schedule: '2026-11-20', completedAt: '2026-11-18T09:00:00Z' })];
    expect(flat(upcoming(all))).toEqual([['2026-11-20', ['done']]]);
    const hidden = upcoming(all, { showCompleted: false });
    expect(hidden.days).toEqual([]);
    expect(hidden.hiddenCount).toBe(1);
  });

  test('hides blocked tasks when asked, and returns dates for those shown', () => {
    const all = [t('pre', '2026-01-01T00:00:00Z'), t('post', '2026-01-02T00:00:00Z', { schedule: '2026-11-20', deadline: '2026-11-21' })];
    const links = [link('pre', 'post')];
    const hidden = upcoming(all, { showBlocked: false }, links);
    expect(hidden.days).toEqual([]);
    expect(hidden.hiddenCount).toBe(1);
    const shown = upcoming(all, {}, links);
    expect([...shown.dates.keys()]).toEqual(['post']);
  });
});

describe('scheduled later', () => {
  const all = [
    created('later', '2026-01-01T00:00:00Z', { listId: 'Garden', schedule: '2026-11-23' }),
    created('later today', '2026-01-02T00:00:00Z', { listId: 'Garden', schedule: '2026-11-18T20:00+00:00[Europe/London]' }),
    created('none', '2026-01-03T00:00:00Z', { listId: 'Garden' }),
  ];

  test('showLater false hides tasks scheduled after today, counted in hiddenCount', () => {
    const result = presetTasks(input({ tasks: all }), 'list-Garden', view({ showLater: false }));
    expect(ids(result)).toEqual(['later today', 'none']);
    expect(result.hiddenCount).toBe(1);
  });

  test('on the scheduled day the task is shown again', () => {
    const monday = { ...input({ tasks: all }), now: Temporal.Instant.from('2026-11-23T08:00:00Z') };
    expect(ids(presetTasks(monday, 'list-Garden', view({ showLater: false })))).toEqual(['later', 'later today', 'none']);
  });
});

describe('Today and completed tasks', () => {
  // 2026-11-18T12:00Z is 21:00 Wednesday in Tokyo.
  const tokyo = (all: PresetInput['tasks']): PresetInput => ({ ...input({ tasks: all }), timeZone: 'Asia/Tokyo' });
  const all = [
    created('open', '2026-01-01T00:00:00Z', { listId: 'Garden', schedule: '2026-11-18' }),
    created('done later', '2026-01-02T00:00:00Z', { listId: 'Garden', completedAt: '2026-11-18T00:30:00Z' }),
    created('done earlier', '2026-01-03T00:00:00Z', { listId: 'Garden', completedAt: '2026-11-18T00:00:00Z' }),
    // 14:30 Tuesday UTC is 23:30 Tuesday in Tokyo: yesterday there.
    created('done yesterday', '2026-01-04T00:00:00Z', { listId: 'Garden', completedAt: '2026-11-17T14:30:00Z' }),
  ];

  test('with completed tasks shown, Today lists those completed today after the open ones, in completion order', () => {
    expect(ids(presetTasks(tokyo(all), 'today', view({ showCompleted: true })))).toEqual(['open', 'done earlier', 'done later']);
  });

  test('with completed tasks hidden, Today lists none of them, and counts them hidden', () => {
    const result = presetTasks(tokyo(all), 'today', view({ showCompleted: false }));
    expect(ids(result)).toEqual(['open']);
    expect(result.hiddenCount).toBe(2);
  });
});
