import { describe, expect, test } from 'vitest';
import type { AccessData } from '../src/access/resolver.ts';
import { DEFAULT_PRESET_VIEW, type PresetView } from '../src/settings.ts';
import { listIdOfPreset, listPresetId, presetTasks, spansLists, type PresetInput } from '../src/presets.ts';
import { created, grant, link, list, task } from './fixtures.ts';

// Completed tasks shown unless a test hides them, whatever the default (which hides them).
const view = (opts: Partial<PresetView> = {}): PresetView => ({ ...DEFAULT_PRESET_VIEW, showCompleted: true, ...opts });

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
    tasks: all,
    links: opts.links ?? [],
    userId: 'alice',
    defaultListId: 'Inbox',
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
