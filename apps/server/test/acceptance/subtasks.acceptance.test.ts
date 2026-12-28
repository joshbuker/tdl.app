import { newId, orderSubtasks, type Id } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ok, settle, startServer, type TestServer } from './harness.ts';

const subtaskTitles = (replica: Replica, taskId: Id): string[] =>
  orderSubtasks([...replica.state().subtasks.values()].filter((s) => s.taskId === taskId)).map((s) => s.title);

describe('Subtasks', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  async function addSubtask(replica: Replica, taskId: Id, title: string): Promise<Id> {
    const result = await replica.addSubtask(taskId, title);
    if (!result.ok) expect.fail(`subtask refused: ${JSON.stringify(result.errors)}`);
    return result.id;
  }

  /** "alice" with "Pack for trip" in her Inbox, holding the subtask "Toothbrush", synced. */
  async function packForTrip() {
    const alice = await server.signUp('alice');
    const alicePhone = await server.device(alice);
    const pack = ok(await alicePhone.createTask(alice.defaultListId, 'Pack for trip'));
    const toothbrush = await addSubtask(alicePhone, pack, 'Toothbrush');
    await settle(alicePhone);
    return { alice, alicePhone, pack, toothbrush };
  }

  test("Viewers can't change subtasks", async () => {
    // Given "bob" can view but not edit "Pack for trip", which has a subtask "Toothbrush"
    const { alice, alicePhone, pack, toothbrush } = await packForTrip();
    const bob = await server.signUp('bob');
    await server.share(alice, { kind: 'task', id: pack }, bob, 'viewer');
    const bobPhone = await server.device(bob);

    // Then "bob" sees "Toothbrush"
    expect(subtaskTitles(bobPhone, pack)).toEqual(['Toothbrush']);

    // But can't check, rename, move or delete it
    const refused = { ok: false, errors: [{ field: 'subtaskId', code: 'forbidden' }] };
    expect(await bobPhone.setSubtaskField(toothbrush, 'checked', true)).toEqual(refused);
    expect(await bobPhone.setSubtaskField(toothbrush, 'title', 'Brush')).toEqual(refused);
    expect(await bobPhone.removeSubtask(toothbrush)).toEqual(refused);
    expect(await bobPhone.addSubtask(pack, 'Charger')).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
    expect(bobPhone.pending()).toEqual([]);

    // Nor by pushing straight to the server
    const record = { type: 'subtask', id: toothbrush } as const;
    expect(await server.push(bob, record, { meta: null, content: { field: 'checked', value: true, replaces: null } })).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(await server.push(bob, record, { meta: null, content: { field: 'title', value: 'Brush', replaces: null } })).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(await server.push(bob, record, { meta: null, content: { field: 'position', value: 'Zz', replaces: null } })).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(await server.push(bob, record, { meta: { kind: 'removeSubtask' }, content: null })).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(
      await server.push(bob, { type: 'subtask', id: newId() }, { meta: { kind: 'createSubtask', taskId: pack }, content: null }),
    ).toMatchObject({ status: 'rejected', code: 'forbidden' });

    await settle(alicePhone, bobPhone);
    expect(subtaskTitles(alicePhone, pack)).toEqual(['Toothbrush']);
    expect(alicePhone.state().subtasks.get(toothbrush)?.checked).toBe(false);
  });

  test('Subtasks have no links, dates or subtasks', async () => {
    // Given "Pack for trip" has a subtask "Toothbrush"
    const { alice, alicePhone, pack, toothbrush } = await packForTrip();
    const record = { type: 'subtask', id: toothbrush } as const;

    // Then "Toothbrush" can't be given a date
    for (const field of ['deadline', 'schedule', 'prioritizeDate', 'duration']) {
      expect(await server.push(alice, record, { meta: null, content: { field, value: '2026-12-31', replaces: null } })).toMatchObject({ status: 'rejected', code: 'invalid' });
    }

    // Or a link
    for (const meta of [
      { kind: 'createLink', prerequisiteId: toothbrush, postrequisiteId: pack },
      { kind: 'createLink', prerequisiteId: pack, postrequisiteId: toothbrush },
    ] as const) {
      expect(await server.push(alice, { type: 'link', id: newId() }, { meta, content: null })).toMatchObject({ status: 'rejected', code: 'not-found' });
    }

    // Or a subtask of its own
    expect(
      await server.push(alice, { type: 'subtask', id: newId() }, { meta: { kind: 'createSubtask', taskId: toothbrush }, content: null }),
    ).toMatchObject({ status: 'rejected', code: 'not-found' });

    await settle(alicePhone);
    expect(subtaskTitles(alicePhone, pack)).toEqual(['Toothbrush']);
    expect(alicePhone.state().links.size).toBe(0);
  });
});
