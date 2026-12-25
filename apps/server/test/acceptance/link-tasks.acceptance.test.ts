import {
  buildGraph,
  newId,
  nextUpTaskIds,
  postrequisitesOf,
  prerequisitesOf,
  redundantLinkIds,
  userGraph,
  type Id,
} from '@tdl/domain';
import { accessData, type Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ok, settle, startServer, withUndo, type TestServer, type User } from './harness.ts';

const graphOf = (replica: Replica) => buildGraph(replica.state().tasks.values(), replica.state().links.values());
/** What the replica's user sees: only the tasks they can see, and the links between them. */
const visibleGraphOf = (replica: Replica, user: User) => {
  const state = replica.state();
  return userGraph(accessData(state), state.tasks.values(), state.links.values(), user.userId);
};

describe('Link tasks', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** A user with two devices and the named tasks in their Inbox, synced to both. */
  async function setUp(...titles: string[]): Promise<{ user: User; phone: Replica; laptop: Replica; ids: Id[] }> {
    const user = await server.signUp('alice');
    const phone = await server.device(user);
    const laptop = await server.device(user);
    const ids: Id[] = [];
    for (const title of titles) ids.push(ok(await phone.createTask(user.defaultListId, title)));
    await settle(phone, laptop);
    return { user, phone, laptop, ids };
  }

  async function addLink(replica: Replica, prerequisiteId: Id, postrequisiteId: Id): Promise<Id> {
    const result = await replica.addLink(prerequisiteId, postrequisiteId);
    if (!result.ok) expect.fail(`link rejected: ${JSON.stringify(result.rejection)}`);
    return result.id;
  }

  /** "A" before "B" before "C", with "B" completed if asked. */
  async function chainOfThree({ completeB }: { completeB: boolean }) {
    const setup = await setUp('A', 'B', 'C');
    const [a, b, c] = setup.ids as [Id, Id, Id];
    await addLink(setup.phone, a, b);
    await addLink(setup.phone, b, c);
    if (completeB) ok(await setup.phone.setTaskField(b, 'completedAt', new Date().toISOString()));
    await settle(setup.phone, setup.laptop);
    return { ...setup, a, b, c };
  }

  test('Add a prerequisite', async () => {
    // Given tasks "Buy paint" and "Paint fence"
    const { phone, laptop, ids } = await setUp('Buy paint', 'Paint fence');
    const [buyPaint, paintFence] = ids as [Id, Id];

    // When the user makes "Buy paint" a prerequisite of "Paint fence"
    const link = await addLink(phone, buyPaint, paintFence);
    await settle(phone, laptop);

    // Then "Buy paint" is listed as a prerequisite of "Paint fence"
    // And "Paint fence" is listed as a postrequisite of "Buy paint"
    const g = graphOf(laptop);
    expect(prerequisitesOf(g, paintFence)).toMatchObject([{ id: link, prerequisiteId: buyPaint }]);
    expect(postrequisitesOf(g, buyPaint)).toMatchObject([{ id: link, postrequisiteId: paintFence }]);
  });

  test('Give a link a reason', async () => {
    // Given "Buy paint" is a prerequisite of "Paint fence"
    const { phone, laptop, ids } = await setUp('Buy paint', 'Paint fence');
    const [buyPaint, paintFence] = ids as [Id, Id];
    const link = await addLink(phone, buyPaint, paintFence);
    await settle(phone, laptop);

    // When the user gives the link the reason "Need the right color first"
    ok(await laptop.setLinkField(link, 'reason', 'Need the right color first'));
    await settle(phone, laptop);

    // Then the link shows that reason
    for (const replica of [phone, laptop]) {
      expect(replica.state().links.get(link)).toMatchObject({ reason: 'Need the right color first' });
    }
  });

  test('Reject a cycle', async () => {
    // Given "A" is a prerequisite of "B" and "B" is a prerequisite of "C"
    const { laptop, a, c } = await chainOfThree({ completeB: false });

    // When the user makes "C" a prerequisite of "A"
    const result = await laptop.addLink(c, a);

    // Then the link is rejected with a message explaining it would create a cycle
    expect(result).toEqual({ ok: false, rejection: { code: 'cycle', prerequisiteId: c, postrequisiteId: a } });
    expect(laptop.pending()).toEqual([]);
  });

  test('Reject a redundant link', async () => {
    // Given "A" is a prerequisite of "B" and "B" is a prerequisite of "C", all incomplete
    const { laptop, a, c } = await chainOfThree({ completeB: false });

    // When the user makes "A" a prerequisite of "C"
    const result = await laptop.addLink(a, c);

    // Then the link is rejected with a message explaining "A" already comes before "C"
    expect(result).toEqual({ ok: false, rejection: { code: 'redundant', prerequisiteId: a, postrequisiteId: c } });
  });

  test('Cycles through completed tasks are still rejected', async () => {
    // Given "A" before "B" before "C", and "B" is completed
    const { laptop, a, c } = await chainOfThree({ completeB: true });

    // When the user makes "C" a prerequisite of "A"
    const result = await laptop.addLink(c, a);

    // Then the link is rejected with a message explaining it would create a cycle
    expect(result).toEqual({ ok: false, rejection: { code: 'cycle', prerequisiteId: c, postrequisiteId: a } });
  });

  test("Completed tasks don't make links redundant", async () => {
    // Given "A" before "B" before "C", and "B" is completed
    const { phone, laptop, a, c } = await chainOfThree({ completeB: true });

    // When the user makes "A" a prerequisite of "C"
    const link = await addLink(laptop, a, c);
    await settle(phone, laptop);

    // Then the link is added
    expect(phone.state().links.get(link)).toMatchObject({ prerequisiteId: a, postrequisiteId: c });
  });

  test('Remove a link', async () => {
    // Given "A" is a prerequisite of "B"
    const { phone, laptop, ids } = await setUp('A', 'B');
    const [a, b] = ids as [Id, Id];
    const link = await addLink(phone, a, b);
    await settle(phone, laptop);

    // When the user removes that link
    ok(await laptop.removeLink(link));
    await settle(phone, laptop);

    // Then neither task lists the other
    const g = graphOf(phone);
    expect(postrequisitesOf(g, a)).toEqual([]);
    expect(prerequisitesOf(g, b)).toEqual([]);
  });

  test('Existing link that becomes redundant is kept', async () => {
    // Given "A" is a prerequisite of "C"
    const { phone, laptop, ids } = await setUp('A', 'B', 'C');
    const [a, b, c] = ids as [Id, Id, Id];
    const aBeforeC = await addLink(phone, a, c);
    await settle(phone, laptop);

    // When the user makes "A" a prerequisite of "B" and "B" a prerequisite of "C"
    await addLink(laptop, a, b);
    await addLink(laptop, b, c);
    await settle(phone, laptop);

    // Then "A" is still a prerequisite of "C"
    // And that link is shown as redundant
    for (const replica of [phone, laptop]) {
      expect(replica.state().links.get(aBeforeC)).toMatchObject({ prerequisiteId: a, postrequisiteId: c });
      expect([...redundantLinkIds(graphOf(replica))]).toEqual([aBeforeC]);
    }
  });

  test('Create and link in one step', async () => {
    // Given a task "Paint fence"
    const { user, phone, laptop, ids } = await setUp('Paint fence');
    const [paintFence] = ids as [Id];
    const { undo, timers } = withUndo(server, user, phone);
    const titled = (replica: Replica, title: string) => [...replica.state().tasks.values()].filter((t) => t.title === title);
    /** Creates "Buy paint" and links it before "Paint fence", as one held action (the client's createTask). */
    const createAndLink = () =>
      undo.edit({ key: 'undo.createdPrerequisite' }, async (options) => {
        const created = ok(await phone.createTask(user.defaultListId, 'Buy paint', '', options));
        const linked = await phone.addLink(created, paintFence, 'hard', '', options);
        if (!linked.ok) expect.fail(`link rejected: ${JSON.stringify(linked.rejection)}`);
        return { created, link: linked.id };
      });

    // When the user adds a prerequisite by typing a title that matches no existing task, "Buy paint"
    // (and, the first time, chooses Undo: the task and its link go together)
    await createAndLink();
    expect(undo.held()).toMatchObject({ kind: 'edit' });
    await undo.undo();
    expect(titled(phone, 'Buy paint')).toEqual([]);
    expect(phone.state().links.size).toBe(0);
    const { created, link } = await createAndLink();
    await settle(phone, laptop);
    expect(titled(laptop, 'Buy paint')).toEqual([]); // Held until its notice goes, both together.
    await timers.expire(undo);
    await settle(phone, laptop);

    // Then a new task "Buy paint" is created and linked as a prerequisite of "Paint fence"
    for (const replica of [phone, laptop]) {
      expect(titled(replica, 'Buy paint')).toMatchObject([{ id: created, listId: user.defaultListId }]);
      expect(prerequisitesOf(graphOf(replica), paintFence)).toMatchObject([{ id: link, prerequisiteId: created }]);
    }
  });

  test("Can't link a task to itself", async () => {
    // Given a task "A"
    const { phone, ids } = await setUp('A');
    const [a] = ids as [Id];

    // When the user searches for a prerequisite to add to "A"
    const result = await phone.addLink(a, a);

    // Then "A" is shown but can't be chosen, with the reason that a task can't be linked to itself
    expect(result).toEqual({ ok: false, rejection: { code: 'self' } });
  });

  test("Recurring tasks can't be linked", async () => {
    // Given "Water plants" repeats every week
    const { phone, laptop, ids } = await setUp('Water plants', 'Repot plants');
    const [waterPlants, repotPlants] = ids as [Id, Id];
    const ctx = { now: Temporal.Instant.from('2026-12-24T14:00:00Z'), timeZone: 'Europe/Paris' };
    ok(await phone.setRecurrence(waterPlants, { kind: 'fixed', unit: 'week', every: 1, weekdays: ['thu'], anchor: '2026-12-24' }, ctx));
    await settle(phone, laptop);

    // When the user tries to make "Water plants" a prerequisite of "Repot plants"
    const result = await laptop.addLink(waterPlants, repotPlants);
    await settle(phone, laptop);

    // Then the link is rejected with a message explaining recurring tasks can't be linked
    expect(result).toEqual({ ok: false, rejection: { code: 'recurring', taskId: waterPlants } });
    expect(graphOf(phone).links.size).toBe(0);
  });

  test('Link already exists', async () => {
    // Given "A" is a prerequisite of "B"
    const { phone, laptop, ids } = await setUp('A', 'B');
    const [a, b] = ids as [Id, Id];
    await addLink(phone, a, b);
    await settle(phone, laptop);

    // When the user searches for a prerequisite to add to "B"
    const result = await laptop.addLink(a, b);

    // Then "A" is shown but can't be chosen, with the reason that it is already linked
    expect(result).toEqual({ ok: false, rejection: { code: 'exists' } });
  });

  test('Both tasks must be editable', async () => {
    // Given "bob" is a viewer of alice's shared list "House", which contains "Paint fence"
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const house = ok(await alicePhone.createList('House'));
    const paintFence = ok(await alicePhone.createTask(house, 'Paint fence'));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'viewer');
    const bobPhone = await server.device(bob);
    const buyPaint = ok(await bobPhone.createTask(bob.defaultListId, 'Buy paint'));
    await settle(bobPhone);

    // When he tries to make his own task "Buy paint" a prerequisite of "Paint fence", or "Paint fence" a prerequisite of "Buy paint"
    const before = await bobPhone.addLink(buyPaint, paintFence);
    const after = await bobPhone.addLink(paintFence, buyPaint);

    // Then the link is rejected with a message explaining he can't edit "Paint fence"
    const rejection = { code: 'not-editable', taskId: paintFence };
    expect(before).toEqual({ ok: false, rejection });
    expect(after).toEqual({ ok: false, rejection });
    expect(bobPhone.pending()).toEqual([]);
    for (const [prerequisiteId, postrequisiteId] of [[buyPaint, paintFence], [paintFence, buyPaint]] as const) {
      const pushed = await server.push(bob, { type: 'link', id: newId() }, { meta: { kind: 'createLink', prerequisiteId, postrequisiteId }, content: null });
      expect(pushed).toMatchObject({ status: 'rejected', code: 'forbidden' });
    }
  });

  test('Private prerequisite on a shared task', async () => {
    // Given "bob" is an editor of alice's shared list "House", which contains "Paint fence"
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const house = ok(await alicePhone.createList('House'));
    const paintFence = ok(await alicePhone.createTask(house, 'Paint fence'));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'editor');
    const bobPhone = await server.device(bob);
    const buyPaint = ok(await bobPhone.createTask(bob.defaultListId, 'Buy paint'));
    await settle(bobPhone);

    // When he makes his own task "Buy paint" a prerequisite of "Paint fence"
    const link = await addLink(bobPhone, buyPaint, paintFence);
    await settle(bobPhone, alicePhone);

    // Then the link is added, and "Paint fence" is blocked for "bob"
    expect(bobPhone.state().links.get(link)).toMatchObject({ prerequisiteId: buyPaint, postrequisiteId: paintFence });
    expect(nextUpTaskIds(visibleGraphOf(bobPhone, bob)).has(paintFence)).toBe(false);

    // And "alice" doesn't see "Buy paint", and "Paint fence" is still next up for her
    const forAlice = visibleGraphOf(alicePhone, alice);
    expect(forAlice.tasks.has(buyPaint)).toBe(false);
    expect(nextUpTaskIds(forAlice).has(paintFence)).toBe(true);
  });
});
