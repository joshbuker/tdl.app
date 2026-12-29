import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  DEFAULT_PRESET_VIEW,
  LIST_PALETTE,
  buildGraph,
  listColor,
  listPresetId,
  moveInOrder,
  nextUpCountByList,
  orderLists,
  presetTasks,
  resolveSettings,
  type Id,
} from '@tdl/domain';
import { accessData, type Replica } from '@tdl/sync';
import { ok, settle, startServer, type TestServer, type User } from './harness.ts';

describe('Lists', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Create a list', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);

    // When the user creates a list "Groceries"
    const groceries = ok(await phone.createList('Groceries'));
    await settle(phone);

    // Then "Groceries" appears among their lists
    const laptop = await server.device(alice);
    const lists = [...laptop.state().lists.values()];
    expect(lists.map((l) => l.title).sort()).toEqual(['Groceries', 'Inbox']);
    expect(laptop.state().lists.get(groceries)).toMatchObject({ title: 'Groceries', ownerId: alice.userId });
  });

  /** The user's own lists in the order they are shown, by title. */
  function shownTitles(replica: Replica): string[] {
    const settings = resolveSettings(replica.state().settings, new Map());
    const lists = orderLists([...replica.state().lists.values()], settings.listOrder);
    return lists.map((l) => l.title);
  }

  async function reorder(replica: Replica, id: Id, toIndex: number): Promise<void> {
    const settings = resolveSettings(replica.state().settings, new Map());
    const shown = orderLists([...replica.state().lists.values()], settings.listOrder).map((l) => l.id);
    ok(await replica.setSetting('listOrder', moveInOrder(settings.listOrder, shown, id, toIndex)));
  }

  /** How many of a list's tasks are next up, as the count beside the list. */
  function nextUpCount(replica: Replica, listId: Id): number {
    const { tasks, links } = replica.state();
    return nextUpCountByList(buildGraph(tasks.values(), links.values())).get(listId) ?? 0;
  }

  function shownInList(replica: Replica, user: User, listId: Id): string[] {
    const state = replica.state();
    const result = presetTasks(
      { access: accessData(state), lists: state.lists, tasks: state.tasks.values(), links: state.links.values(), userId: user.userId, defaultListId: user.defaultListId, timeZone: 'UTC', now: Temporal.Now.instant() },
      listPresetId(listId) as `list-${string}`,
      DEFAULT_PRESET_VIEW,
    );
    return result.tasks.map((t) => t.title);
  }

  test('Duplicate list titles are allowed', async () => {
    // Given a list "Groceries"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    ok(await phone.createList('Groceries'));

    // When the user creates another list "Groceries"
    ok(await phone.createList('Groceries'));
    await settle(phone);

    // Then they have two lists called "Groceries"
    const lists = [...(await server.device(alice)).state().lists.values()];
    expect(lists.filter((l) => l.title === 'Groceries')).toHaveLength(2);
  });

  test('Rename a list', async () => {
    // Given lists "Groceries" and "Home"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const groceries = ok(await phone.createList('Groceries'));
    ok(await phone.createList('Home'));
    ok(await phone.createTask(groceries, 'Buy milk'));

    // When the user renames "Groceries" to "Shopping"
    ok(await phone.setListField(groceries, 'title', 'Shopping'));
    await settle(phone);

    // Then the list is called "Shopping" and keeps its tasks
    const laptop = await server.device(alice);
    expect(laptop.state().lists.get(groceries)?.title).toBe('Shopping');
    expect([...laptop.state().tasks.values()].find((t) => t.title === 'Buy milk')?.listId).toBe(groceries);
  });

  test('Random color by default', async () => {
    // When the user creates a list without choosing a color
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const id = ok(await phone.createList('Garden'));
    await settle(phone);

    // Then the list has a color
    const list = (await server.device(alice)).state().lists.get(id);
    expect(list?.color).toBe('');
    expect(LIST_PALETTE).toContain(listColor(list as NonNullable<typeof list>));
  });

  test('Color must be a hex code', async () => {
    // When the user sets a list's color to "red"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const id = ok(await phone.createList('Garden'));
    const result = await phone.setListField(id, 'color', 'red');

    // Then it is rejected because colors are hex codes
    expect(result).toEqual({ ok: false, errors: [{ field: 'color', code: 'invalid' }] });
    expect(phone.state().lists.get(id)?.color).toBe('');
    ok(await phone.setListField(id, 'color', '#ABCDEF'));
    expect(phone.state().lists.get(id)?.color).toBe('#abcdef');
  });

  test('Reorder lists', async () => {
    // Given lists "Groceries" then "Home"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    ok(await phone.createList('Groceries'));
    const home = ok(await phone.createList('Home'));
    await settle(phone);
    expect(shownTitles(phone)).toEqual(['Groceries', 'Home', 'Inbox']);

    // When the user moves "Home" above "Groceries"
    await reorder(phone, home, 0);
    await settle(phone);

    // Then "Home" is shown first, on every device
    expect(shownTitles(phone)).toEqual(['Home', 'Groceries', 'Inbox']);
    expect(shownTitles(await server.device(alice))).toEqual(['Home', 'Groceries', 'Inbox']);
  });

  test('Shared list with the same title', async () => {
    // Given "bob" has a list "Groceries"
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const bobPhone = await server.device(bob);
    ok(await bobPhone.createList('Groceries'));
    const aliceGroceries = ok(await alicePhone.createList('Groceries'));
    await settle(alicePhone, bobPhone);

    // When "alice" shares her list "Groceries" with him
    await server.share(alice, { kind: 'list', id: aliceGroceries }, bob, 'editor');
    await settle(alicePhone, bobPhone);

    // Then "bob" sees both lists, with "alice" shown next to hers
    const groceries = [...bobPhone.state().lists.values()].filter((l) => l.title === 'Groceries');
    expect(groceries.map((l) => l.ownerId).sort()).toEqual([alice.userId, bob.userId].sort());
  });

  test('Order is per user', async () => {
    // Given "alice" shares "House" with "bob"
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const bobPhone = await server.device(bob);
    ok(await alicePhone.createList('Attic'));
    const house = ok(await alicePhone.createList('House'));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'editor');
    await settle(alicePhone, bobPhone);
    const before = shownTitles(alicePhone);

    // When "bob" moves "House" to the top of his lists
    await reorder(bobPhone, house, 0);
    await settle(alicePhone, bobPhone);

    // Then "alice"'s order of lists is unchanged
    expect(shownTitles(bobPhone)[0]).toBe('House');
    expect(shownTitles(alicePhone)).toEqual(before);
  });

  test('List shows its next-up count', async () => {
    // Given "Home" has "A" before "B", both incomplete
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const home = ok(await phone.createList('Home'));
    const a = ok(await phone.createTask(home, 'A'));
    const b = ok(await phone.createTask(home, 'B'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    await settle(phone);

    // Then "Home" shows a count of 1
    expect(nextUpCount(await server.device(alice), home)).toBe(1);
  });

  test('Filter by list', async () => {
    // Given "Buy milk" is in "Groceries" and "Paint fence" is in "Home"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const groceries = ok(await phone.createList('Groceries'));
    const home = ok(await phone.createList('Home'));
    ok(await phone.createTask(groceries, 'Buy milk'));
    ok(await phone.createTask(home, 'Paint fence'));
    await settle(phone);

    // When the user selects "Groceries"
    // Then "Buy milk" is shown and "Paint fence" is not
    expect(shownInList(phone, alice, groceries)).toEqual(['Buy milk']);
  });

  test('Delete a list with tasks', async () => {
    // Given a list "Groceries" with the task "Buy milk"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const groceries = ok(await phone.createList('Groceries'));
    const milk = ok(await phone.createTask(groceries, 'Buy milk'));
    await settle(phone);

    // When the user deletes "Groceries"
    ok(await phone.trashList(groceries));
    await settle(phone);

    // Then "Groceries" and "Buy milk" are in the Trash
    const laptop = await server.device(alice);
    const { lists, tasks, trash } = laptop.state();
    expect(lists.has(groceries)).toBe(false);
    expect(tasks.has(milk)).toBe(false);
    expect(trash.lists.get(groceries)).toMatchObject({ title: 'Groceries', trashed: { by: alice.userId } });
    expect(trash.tasks.get(milk)).toMatchObject({ title: 'Buy milk', trashed: null });
  });

  test('Cannot delete the default list', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);

    // When the user tries to delete their default list
    ok(await phone.trashList(alice.defaultListId));
    await settle(phone);

    // Then it is not deleted (telling the user why is the app's, before it sends anything)
    expect(phone.rejected()).toMatchObject([{ code: 'invalid', op: { record: { type: 'list', id: alice.defaultListId }, meta: { kind: 'trash' } } }]);
    expect(phone.state().lists.get(alice.defaultListId)?.title).toBe('Inbox');
    expect((await server.device(alice)).state().trash.lists.size).toBe(0);
  });

  test('Restoring a task restores its list', async () => {
    // Given "Groceries" and its task "Buy milk" are in the Trash
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const groceries = ok(await phone.createList('Groceries'));
    const milk = ok(await phone.createTask(groceries, 'Buy milk'));
    ok(await phone.trashList(groceries));
    await settle(phone);

    // When the user restores "Buy milk"
    ok(await phone.restoreTask(milk));
    await settle(phone);

    // Then "Groceries" is restored with "Buy milk" in it
    const laptop = await server.device(alice);
    expect(laptop.state().lists.get(groceries)?.title).toBe('Groceries');
    expect(laptop.state().tasks.get(milk)).toMatchObject({ title: 'Buy milk', listId: groceries });
    expect(laptop.state().trash.tasks.size).toBe(0);
  });
});

describe('Next up', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Counts show next-up tasks', async () => {
    // Given the list "Home" has "A" before "B", both incomplete, and a completed task "C"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const home = ok(await phone.createList('Home'));
    const a = ok(await phone.createTask(home, 'A'));
    const b = ok(await phone.createTask(home, 'B'));
    const c = ok(await phone.createTask(home, 'C'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    ok(await phone.setTaskField(c, 'completedAt', new Date().toISOString()));
    await settle(phone);

    // Then "Home" shows a count of 1
    const { tasks, links } = (await server.device(alice)).state();
    expect(nextUpCountByList(buildGraph(tasks.values(), links.values())).get(home)).toBe(1);
  });
});
