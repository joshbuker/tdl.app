import { MemoryKeyValue, ServerApi, UndoController, type NoticeText, type Timers } from '@tdl/app-core';
import { newId, type Id } from '@tdl/domain';
import { MemoryStore, type Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, settle, startServer, taskTitled, titles, type TestServer, type User } from './harness.ts';

const NOTICE: NoticeText = { key: 'notices.changed' };
const now = () => new Date().toISOString();

/** Timers a test runs by hand: `expire()` is the notice going. */
class ManualTimers implements Timers {
  private readonly pending = new Map<number, () => void>();
  private next = 0;

  set(fn: () => void): unknown {
    this.next += 1;
    this.pending.set(this.next, fn);
    return this.next;
  }

  clear(handle: unknown): void {
    this.pending.delete(handle as number);
  }

  /** Runs every timer due, as if their notices had gone, and waits for what they started. */
  async expire(undo: UndoController): Promise<void> {
    for (const fn of [...this.pending.values()]) fn();
    this.pending.clear();
    await undo.apply(); // Settles once anything being applied has been.
  }

  count(): number {
    return this.pending.size;
  }
}

describe('Undo', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** Undo over `replica`, for `user`'s session, with timers the test runs. */
  function undoFor(user: User, replica: Replica) {
    const timers = new ManualTimers();
    const errors: unknown[] = [];
    const undo = new UndoController({
      replica,
      server: () => new ServerApi({ baseUrl: server.url, token: user.token, credentials: 'omit' }),
      keyValue: new MemoryKeyValue(),
      durationMs: () => 4500,
      onError: (error) => errors.push(error),
      timers,
    });
    return { undo, timers, errors };
  }

  /** "alice" with the list "Home" holding `taskTitles`, shared with "bob" as an editor, both synced. */
  async function sharedHome(...taskTitles: string[]) {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const store = new MemoryStore();
    const deviceId = newId();
    const alicePhone = await server.device(alice, { store, deviceId });
    const home = ok(await alicePhone.createList('Home'));
    const tasks: Id[] = [];
    for (const title of taskTitles) tasks.push(ok(await alicePhone.createTask(home, title)));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: home }, bob, 'editor');
    const bobPhone = await server.device(bob);
    await settle(alicePhone, bobPhone);
    return { alice, bob, alicePhone, bobPhone, home, tasks, store, deviceId, ...undoFor(alice, alicePhone) };
  }

  test('Undo an edit', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const task = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    const { undo } = undoFor(alice, phone);

    // When the user renames "Paint fence" to "Stain fence" and chooses Undo
    ok(await undo.edit(NOTICE, (options) => phone.setTaskField(task, 'title', 'Stain fence', options)));
    expect(titles(phone)).toEqual(['Stain fence']);
    await undo.undo();

    // Then the task is called "Paint fence" again
    expect(titles(phone)).toEqual(['Paint fence']);
  });

  test('Undo a link', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    const { undo } = undoFor(alice, phone);

    // When the user makes "Buy paint" a prerequisite of "Paint fence" and chooses Undo
    const linked = await undo.edit(NOTICE, (options) => phone.addLink(buyPaint, paintFence, 'hard', '', options));
    expect(linked.ok).toBe(true);
    expect(phone.state().links.size).toBe(1);
    await undo.undo();

    // Then the tasks are not linked
    expect(phone.state().links.size).toBe(0);
    await settle(phone);
    expect(phone.state().links.size).toBe(0);
  });

  test('Change applied once the notice is gone', async () => {
    // Given "alice" and "bob" share the list "Home"
    const { alicePhone, bobPhone, tasks, undo, timers } = await sharedHome('Paint fence');
    const [paintFence] = tasks as [Id];

    // When "alice" renames "Paint fence" to "Stain fence"
    ok(await undo.edit(NOTICE, (options) => alicePhone.setTaskField(paintFence, 'title', 'Stain fence', options)));

    // Then "bob" still sees "Paint fence" while her Undo notice shows
    await settle(alicePhone, bobPhone);
    expect(undo.held()).not.toBeNull();
    expect(titles(bobPhone)).toEqual(['Paint fence']);

    // And "bob" sees "Stain fence" once her notice is gone
    await timers.expire(undo);
    expect(undo.held()).toBeNull();
    await settle(alicePhone, bobPhone);
    expect(titles(bobPhone)).toEqual(['Stain fence']);
  });

  test('Undone change never syncs', async () => {
    // Given "alice" and "bob" share the list "Home"
    const { alicePhone, bobPhone, home, tasks, undo, alice } = await sharedHome('Call plumber');
    const [callPlumber] = tasks as [Id];
    const historyBefore = alicePhone.history(callPlumber).length;

    // When "alice" moves "Call plumber" to another list and chooses Undo
    ok(await undo.edit(NOTICE, (options) => alicePhone.moveTask(callPlumber, alice.defaultListId, options)));
    expect(alicePhone.state().tasks.get(callPlumber)?.listId).toBe(alice.defaultListId);
    await undo.undo();
    await settle(alicePhone, bobPhone);

    // Then "bob" never sees the change
    expect(bobPhone.state().tasks.get(callPlumber)?.listId).toBe(home);
    expect(alicePhone.state().tasks.get(callPlumber)?.listId).toBe(home);

    // And the task's history doesn't show it
    expect(alicePhone.history(callPlumber)).toHaveLength(historyBefore);
    expect(bobPhone.history(callPlumber).map((entry) => entry.change)).not.toContainEqual(expect.objectContaining({ kind: 'moveTask' }));
  });

  test('Undo a list rename', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const home = ok(await phone.createList('Home'));
    const { undo } = undoFor(alice, phone);

    // When the user renames the list "Home" to "House" and chooses Undo
    ok(await undo.edit(NOTICE, (options) => phone.setListField(home, 'title', 'House', options)));
    expect(phone.state().lists.get(home)?.title).toBe('House');
    await undo.undo();

    // Then the list is called "Home" again
    expect(phone.state().lists.get(home)?.title).toBe('Home');
  });

  test('Undo removing a collaborator', async () => {
    // Given "alice" shares the list "Home" with "bob"
    const { alicePhone, bobPhone, bob, home, undo, timers, errors } = await sharedHome('Paint fence');
    const grant = [...alicePhone.state().grants.values()].find((g) => g.userId === bob.userId);
    if (grant === undefined) expect.fail('no grant');

    // When "alice" removes "bob" and chooses Undo
    await undo.request({ kind: 'removeGrants', grantIds: [grant.id] }, NOTICE);
    expect(undo.held()).toMatchObject({ kind: 'request' });
    await undo.undo();
    expect(timers.count()).toBe(0);

    // Then "bob" never loses access to "Home"
    await settle(alicePhone, bobPhone);
    expect(bobPhone.state().lists.has(home)).toBe(true);
    expect(titles(bobPhone)).toEqual(['Paint fence']);
    expect(alicePhone.state().grants.has(grant.id)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('A new action applies the held one', async () => {
    // Given "alice" and "bob" share the list "Home"
    const { alicePhone, bobPhone, tasks, undo } = await sharedHome('Buy milk', 'Buy eggs');
    const [buyMilk, buyEggs] = tasks as [Id, Id];

    // When "alice" completes "Buy milk", then completes "Buy eggs"
    ok(await undo.edit(NOTICE, (options) => alicePhone.setTaskField(buyMilk, 'completedAt', now(), options)));
    ok(await undo.edit(NOTICE, (options) => alicePhone.setTaskField(buyEggs, 'completedAt', now(), options)));

    // Then "bob" sees "Buy milk" complete without waiting for the notice
    await settle(alicePhone, bobPhone);
    expect(bobPhone.state().tasks.get(buyMilk)?.completedAt).not.toBeNull();
    expect(bobPhone.state().tasks.get(buyEggs)?.completedAt).toBeNull();

    // And Undo now cancels only completing "Buy eggs"
    await undo.undo();
    expect(alicePhone.state().tasks.get(buyEggs)?.completedAt).toBeNull();
    expect(alicePhone.state().tasks.get(buyMilk)?.completedAt).not.toBeNull();
    await settle(alicePhone, bobPhone);
    expect(bobPhone.state().tasks.get(buyEggs)?.completedAt).toBeNull();
    expect(bobPhone.state().tasks.get(buyMilk)?.completedAt).not.toBeNull();
  });

  test('Held change kept when the app closes', async () => {
    // Given the user completed "Buy milk" and its Undo notice is showing
    const { alice, alicePhone, bobPhone, tasks, undo, store, deviceId } = await sharedHome('Buy milk');
    const [buyMilk] = tasks as [Id];
    ok(await undo.edit(NOTICE, (options) => alicePhone.setTaskField(buyMilk, 'completedAt', now(), options)));
    expect(undo.held()).not.toBeNull();

    // When the app is closed without a warning
    // And the user opens it again
    const reopened = await server.device(alice, { store, deviceId });

    // Then "Buy milk" is complete, and the change syncs
    expect(taskTitled(reopened, 'Buy milk').completedAt).not.toBeNull();
    expect(reopened.heldAction()).toBeNull();
    await settle(reopened, bobPhone);
    expect(reopened.pending()).toEqual([]);
    expect(bobPhone.state().tasks.get(buyMilk)?.completedAt).not.toBeNull();
  });

  test('No Undo for settings', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const laptop = await server.device(alice);
    const buyMilk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    const { undo } = undoFor(alice, phone);
    ok(await undo.edit(NOTICE, (options) => phone.setTaskField(buyMilk, 'completedAt', now(), options)));
    const changes: (string | null)[] = [];
    undo.onChange(() => changes.push(undo.held()?.kind ?? null));

    // When the user changes their theme
    ok(await phone.setSetting('theme', 'dark'));

    // Then no Undo is offered
    // (the held completion is applied and its notice goes; the theme shows no notice of its own)
    expect(undo.held()).toBeNull();
    expect(changes).toEqual([null]);
    expect(phone.heldAction()).toBeNull();
    await settle(phone, laptop);
    expect(laptop.state().settings.get('theme')).toBe('dark');
    expect(laptop.state().tasks.get(buyMilk)?.completedAt).not.toBeNull();
  });

  test('Undo offline', async () => {
    // Given the user is offline
    const alice = await server.signUp('alice');
    const network = new Network();
    const phone = await server.device(alice, { network });
    const buyMilk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone);
    network.online = false;
    const { undo } = undoFor(alice, phone);

    // When they complete "Buy milk" and choose Undo
    ok(await undo.edit(NOTICE, (options) => phone.setTaskField(buyMilk, 'completedAt', now(), options)));
    await phone.sync();
    expect(phone.status()).toBe('offline');
    await undo.undo();

    // Then "Buy milk" is incomplete, and nothing is waiting to sync
    expect(phone.state().tasks.get(buyMilk)?.completedAt).toBeNull();
    expect(phone.pending()).toEqual([]);
    expect(phone.heldAction()).toBeNull();
  });
});
