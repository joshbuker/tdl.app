import { presetTasks, DEFAULT_PRESET_VIEW, type Id, type PresetId, type PresetView } from '@tdl/domain';
import { accessData, type Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ok, settle, startServer, type TestServer, type User } from './harness.ts';

const now = () => new Date().toISOString();

describe('Filtering and sorting', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** The titles the preset shows on the user's device. */
  function shown(replica: Replica, user: User, preset: Exclude<PresetId, 'today' | 'upcoming'>, view: Partial<PresetView> = {}): string[] {
    const state = replica.state();
    const result = presetTasks(
      { access: accessData(state), tasks: state.tasks.values(), links: state.links.values(), userId: user.userId, defaultListId: user.defaultListId },
      preset,
      { ...DEFAULT_PRESET_VIEW, ...view },
    );
    return result.tasks.map((t) => t.title);
  }

  test('Inbox shows the default list', async () => {
    // Given "Buy milk" is in the user's default list, and "Paint fence" is in "House"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const house = ok(await phone.createList('House'));
    ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    ok(await phone.createTask(house, 'Paint fence'));
    await settle(phone);

    // When the user selects Inbox
    // Then only "Buy milk" is shown
    expect(shown(phone, alice, 'inbox')).toEqual(['Buy milk']);
  });

  test('Shared with me', async () => {
    // Given "bob" shared "Paint fence" directly with "alice", and she can't see its list "House"
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const bobPhone = await server.device(bob);
    const house = ok(await bobPhone.createList('House'));
    const paintFence: Id = ok(await bobPhone.createTask(house, 'Paint fence'));
    ok(await bobPhone.createTask(house, 'Fix roof'));
    await settle(bobPhone);
    await server.share(bob, { kind: 'task', id: paintFence }, alice, 'editor');
    const alicePhone = await server.device(alice);

    // When she selects Shared with me
    // Then "Paint fence" is shown, without its list
    expect(shown(alicePhone, alice, 'shared')).toEqual(['Paint fence']);
    expect([...alicePhone.state().lists.values()].map((l) => l.title)).toEqual(['Inbox']);
  });

  test('Hide completed tasks', async () => {
    // Given "Buy milk" is completed
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    ok(await phone.createTask(alice.defaultListId, 'Buy eggs'));
    ok(await phone.setTaskField(milk, 'completedAt', now()));
    await settle(phone);

    // When the user hides completed tasks
    // Then "Buy milk" is not shown
    expect(shown(phone, alice, 'inbox', { showCompleted: false })).toEqual(['Buy eggs']);
    expect(shown(phone, alice, 'inbox', { showCompleted: true })).toEqual(['Buy eggs', 'Buy milk']);
  });

  test('Hide blocked tasks', async () => {
    // Given "Paint fence" waits on its incomplete prerequisite "Buy paint"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    await settle(phone);

    // When the user selects All Tasks and hides blocked tasks
    // Then "Paint fence" is not shown, and "Buy paint" is
    expect(shown(phone, alice, 'all', { showBlocked: false })).toEqual(['Buy paint']);
  });
});
