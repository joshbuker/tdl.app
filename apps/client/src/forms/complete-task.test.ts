import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { buildGraph, newId, type Id } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, type DeviceState, type Transport } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { beforeCompleting, blockedWarning, completeTask } from './complete-task.ts';

const NOW = '2026-12-23T10:00:00.000Z';
const now = (): string => NOW;

/** A device that never reaches the server: everything stays on it. */
const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};

/** Notices that never go by themselves, so a held action stays held. */
const neverExpire: Timers = { set: () => 0, clear: () => undefined };

/** A replica with the tasks named, in one list, and Undo over it. */
async function setup(...titles: string[]) {
  const userId = newId();
  const replica = await Replica.open({
    store: new MemoryStore(),
    transport: offline,
    userId,
    deviceId: 'phone',
  });
  const list = await replica.createList('Home');
  if (!list.ok) throw new Error('no list');
  const ids: Id[] = [];
  for (const title of titles) {
    const created = await replica.createTask(list.value, title);
    if (!created.ok) throw new Error('no task');
    ids.push(created.value);
  }
  const undo = new UndoController({
    replica,
    server: () => new ServerApi({ baseUrl: 'http://localhost', token: 'tok' }),
    keyValue: new MemoryKeyValue(),
    durationMs: () => 4500,
    onError: (error) => {
      throw error;
    },
    timers: neverExpire,
  });
  return { replica, undo, ids };
}

async function link(replica: Replica, pre: Id, post: Id, kind: 'hard' | 'soft' = 'hard') {
  const linked = await replica.addLink(pre, post, kind);
  if (!linked.ok) throw new Error('not linked');
  return linked.id;
}

const completedAt = (replica: Replica, id: Id): string | null | undefined =>
  replica.state().tasks.get(id)?.completedAt;

const graphOf = (replica: Replica) =>
  buildGraph(replica.state().tasks.values(), replica.state().links.values());

describe('beforeCompleting', () => {
  test('warns with the open hard prerequisites, and only those', async () => {
    const { replica, ids } = await setup('A', 'B', 'Soft', 'Done', 'Further up');
    const [a, b, soft, done, further] = ids as [Id, Id, Id, Id, Id];
    await link(replica, a, b);
    await link(replica, soft, b, 'soft');
    await link(replica, done, b);
    await link(replica, further, a);
    await replica.setTaskField(done, 'completedAt', NOW);

    expect(beforeCompleting(graphOf(replica), b)).toEqual({ kind: 'warn', prerequisiteIds: [a] });
  });

  test('completes at once with no open hard prerequisites', async () => {
    const { replica, ids } = await setup('A', 'B');
    const [a, b] = ids as [Id, Id];
    await link(replica, a, b, 'soft');

    expect(beforeCompleting(graphOf(replica), b)).toEqual({ kind: 'complete' });
  });
});

describe('completeTask', () => {
  test('alone completes only the task', async () => {
    const { replica, undo, ids } = await setup('A', 'B');
    const [a, b] = ids as [Id, Id];
    await link(replica, a, b);

    expect(await completeTask(undo, replica, b, { kind: 'alone' }, now)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(completedAt(replica, b)).toBe(NOW);
    expect(completedAt(replica, a)).toBeNull();
    expect(undo.held()).toMatchObject({
      kind: 'edit',
      notice: { key: 'undo.completed', params: { title: 'B' } },
    });
  });

  test('completeToo holds one action with both completions, and Undo reverts both', async () => {
    const { replica, undo, ids } = await setup('A', 'B');
    const [a, b] = ids as [Id, Id];
    await link(replica, a, b);
    const pending = replica.pending().length;

    await completeTask(undo, replica, b, { kind: 'completeToo', ids: [a] }, now);

    expect(completedAt(replica, a)).toBe(NOW);
    expect(completedAt(replica, b)).toBe(NOW);
    expect(undo.held()).toEqual({
      kind: 'edit',
      action: replica.heldAction(),
      notice: { key: 'undo.completedWith', params: { title: 'B', count: '1' } },
    });

    await undo.undo();
    expect(completedAt(replica, a)).toBeNull();
    expect(completedAt(replica, b)).toBeNull();
    expect(replica.pending()).toHaveLength(pending); // Nothing waits to sync.
  });

  test('unlink removes only the ticked links, as one action with the completion', async () => {
    const { replica, undo, ids } = await setup('A', 'C', 'B');
    const [a, c, b] = ids as [Id, Id, Id];
    const aToB = await link(replica, a, b);
    const cToB = await link(replica, c, b);

    await completeTask(undo, replica, b, { kind: 'unlink', ids: [a] }, now);

    expect(replica.state().links.has(aToB)).toBe(false);
    expect(replica.state().links.has(cToB)).toBe(true);
    expect(completedAt(replica, b)).toBe(NOW);
    expect(completedAt(replica, a)).toBeNull();
    expect(undo.held()).toMatchObject({
      notice: { key: 'undo.completedUnlinking', params: { title: 'B', count: '1' } },
    });

    await undo.undo();
    expect(replica.state().links.has(aToB)).toBe(true);
    expect(completedAt(replica, b)).toBeNull();
  });

  test('nothing ticked completes the task alone', async () => {
    const { replica, undo, ids } = await setup('A', 'B');
    const [a, b] = ids as [Id, Id];
    await link(replica, a, b);

    await completeTask(undo, replica, b, { kind: 'completeToo', ids: [] }, now);

    expect(completedAt(replica, a)).toBeNull();
    expect(undo.held()).toMatchObject({ notice: { key: 'undo.completed' } });
  });

  test('a change that fails cancels the whole action', async () => {
    const { replica, undo, ids } = await setup('A', 'B');
    const [a, b] = ids as [Id, Id];
    await link(replica, a, b);

    const result = await completeTask(
      undo,
      replica,
      b,
      { kind: 'completeToo', ids: [a, 'missing'] },
      now,
    );

    expect(result).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
    expect(completedAt(replica, a)).toBeNull();
    expect(completedAt(replica, b)).toBeNull();
    expect(undo.held()).toBeNull();
    expect(replica.heldAction()).toBeNull();
  });
});

describe('blockedWarning', () => {
  const at = (n: number): string => new Date(Date.UTC(2026, 11, 15, 0, 0, n)).toISOString();

  function state(): DeviceState {
    const s: DeviceState = {
      lists: new Map(),
      tasks: new Map(),
      links: new Map(),
      subtasks: new Map(),
      grants: new Map(),
      settings: new Map(),
      trash: {
        tasks: new Map(),
        lists: new Map(),
        links: new Map(),
        subtasks: new Map(),
        listMarks: new Map(),
      },
    };
    for (const [id, ownerId] of [
      ['inbox', 'me'],
      ['house', 'bob'],
      ['bobs', 'bob'],
    ] as const) {
      s.lists.set(id, {
        id,
        title: id,
        ownerId,
        color: '',
        icon: '',
        editorsCanShare: false,
        createdAt: at(0),
      });
    }
    s.grants.set('g', {
      id: 'g',
      userId: 'me',
      target: { kind: 'list', id: 'house' },
      role: 'viewer',
    });
    const task = (id: Id, title: string, listId: Id): void => {
      s.tasks.set(id, {
        id,
        listId,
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
        createdAt: at(0),
      });
    };
    task('b', 'B', 'inbox');
    task('a', 'A', 'inbox');
    task('ladder', 'Fetch ladder', 'house');
    task('hidden', 'Get paid', 'bobs');
    const linkTo = (id: Id, pre: Id): void => {
      s.links.set(id, {
        id,
        prerequisiteId: pre,
        postrequisiteId: 'b',
        kind: 'hard',
        reason: '',
        createdAt: at(0),
      });
    };
    linkTo('l1', 'ladder');
    linkTo('l2', 'a');
    linkTo('l3', 'hidden');
    return s;
  }

  test('the visible open prerequisites by title, with those the user may change', () => {
    expect(blockedWarning(state(), 'me', 'b')).toEqual({
      taskId: 'b',
      title: 'B',
      prerequisites: [
        { id: 'a', title: 'A', editable: true },
        { id: 'ladder', title: 'Fetch ladder', editable: false },
      ],
    });
  });

  test('null when nothing blocks it', () => {
    const s = state();
    s.links.clear();
    expect(blockedWarning(s, 'me', 'b')).toBeNull();
  });
});
