// Sync conformance: devices that edit and share, offline or through lossy transports, still converge,
// on the state the server's feed describes. The seeded random runs are in seeds-*.test.ts, and the
// long offline catch-up in catch-up.test.ts, so they run at the same time as these.
import type { Id } from '@tdl/domain';
import { seededRandom, tagIdsOf, type Replica, type Transport } from '@tdl/sync';
import { and, eq, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { operations } from '../../src/db/schema.ts';
import { Network, ok, settle, startServer, type TestServer, type User } from '../acceptance/harness.ts';
import { faulty, NO_FAULTS, type Faults } from './faulty-transport.ts';
import { serverState, serverTaggings } from './server-state.ts';

describe('Sync conformance', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** The grant giving `user` access, as the replica sees it. */
  function grantOf(replica: Replica, user: User): Id {
    const grant = [...replica.state().grants.values()].find((g) => g.userId === user.userId);
    if (grant === undefined) expect.fail('no grant');
    return grant.id;
  }

  test('Field-level merge', async () => {
    const alice = await server.signUp('alice');
    const [laptopNet, phoneNet] = [new Network(), new Network()];
    const laptop = await server.device(alice, { network: laptopNet });
    const phone = await server.device(alice, { network: phoneNet });
    const task = ok(await laptop.createTask(alice.defaultListId, 'Paint fence'));
    await settle(laptop, phone);

    // Both devices edit the same task offline, each a different field.
    laptopNet.online = false;
    phoneNet.online = false;
    ok(await laptop.setTaskField(task, 'title', 'Paint the fence'));
    ok(await phone.setTaskField(task, 'notes', 'Use the blue paint'));
    laptopNet.online = true;
    phoneNet.online = true;
    await settle(laptop, phone);

    const merged = { title: 'Paint the fence', notes: 'Use the blue paint' };
    for (const device of [laptop, phone, await server.device(alice)]) expect(device.state().tasks.get(task)).toMatchObject(merged);
  });

  test('Newest wins', async () => {
    const alice = await server.signUp('alice');
    // Clocks ahead of the server's, so each rename's HLC is exactly its device's `now`.
    const base = Date.now() + 3_600_000;
    const offsets = [1, 3, 2];
    const networks: Network[] = [];
    const devices: Replica[] = [];
    for (const offset of offsets) {
      const network = new Network();
      networks.push(network);
      devices.push(await server.device(alice, { network, now: () => base + offset }));
    }
    const [first, newest, middle] = devices as [Replica, Replica, Replica];
    const task = ok(await first.createTask(alice.defaultListId, 'Paint fence'));
    await settle(...devices);

    for (const network of networks) network.online = false;
    for (const [i, device] of devices.entries()) ok(await device.setTaskField(task, 'title', `rename ${String(offsets[i])}`));
    const hlcs = devices.map((d) => d.pending()[0]?.hlc.slice(0, 15));
    expect(hlcs).toEqual(offsets.map((offset) => String(base + offset).padStart(15, '0')));

    // The newest rename reaches the server first, and the oldest last.
    for (const network of networks) network.online = true;
    for (const device of [newest, middle, first]) await device.sync();
    await settle(...devices);

    for (const device of [...devices, await server.device(alice)]) expect(device.state().tasks.get(task)?.title).toBe('rename 3');
  });

  test('Grant changes while offline', async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const house = ok(await alicePhone.createList('House'));
    const [a, b, c] = [
      ok(await alicePhone.createTask(house, 'A')),
      ok(await alicePhone.createTask(house, 'B')),
      ok(await alicePhone.createTask(house, 'C')),
    ];
    const ab = await alicePhone.addLink(a, b);
    if (!ab.ok) expect.fail(JSON.stringify(ab.rejection));
    await settle(alicePhone);
    const network = new Network();
    const bobPhone = await server.device(bob, { network });
    network.online = false;

    // While bob is offline, alice shares House, edits it, removes him, edits again, and re-shares it.
    await server.share(alice, { kind: 'list', id: house }, bob, 'editor');
    ok(await alicePhone.setTaskField(a, 'title', 'A, shared'));
    const bc = await alicePhone.addLink(b, c);
    if (!bc.ok) expect.fail(JSON.stringify(bc.rejection));
    ok(await alicePhone.removeLink(ab.id));
    await settle(alicePhone);
    expect((await server.request('DELETE', `/api/grants/${grantOf(alicePhone, bob)}`, { token: alice.token })).status).toBe(204);
    ok(await alicePhone.setTaskField(c, 'notes', 'while bob was removed'));
    ok(await alicePhone.removeLink(bc.id));
    const ca = await alicePhone.addLink(c, a, 'soft');
    if (!ca.ok) expect.fail(JSON.stringify(ca.rejection));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'viewer');
    await settle(alicePhone);

    network.online = true;
    await settle(bobPhone, alicePhone);

    const houseOf = (replica: Replica) => {
      const { lists, tasks, links } = replica.state();
      const houseTasks = [...tasks.values()].filter((t) => t.listId === house);
      const ids = new Set(houseTasks.map((t) => t.id));
      return { list: lists.get(house), tasks: houseTasks, links: [...links.values()].filter((l) => ids.has(l.prerequisiteId)) };
    };
    expect(houseOf(bobPhone)).toEqual(houseOf(alicePhone));
    expect(houseOf(bobPhone).links.map((l) => l.id)).toEqual([ca.id]);
    expect(bobPhone.state()).toEqual((await server.device(bob)).state());
    expect(bobPhone.state()).toEqual(await serverState(server, bob));
  });

  describe('Tags', () => {
    /** Two of alice's devices that both have a tag and a task, and are then offline. */
    async function offlinePair() {
      const alice = await server.signUp('alice');
      const networks = [new Network(), new Network()] as const;
      const phone = await server.device(alice, { network: networks[0] });
      const laptop = await server.device(alice, { network: networks[1] });
      const task = ok(await phone.createTask(alice.defaultListId, 'Call the bank'));
      const tag = ok(await phone.createTag({ title: 'Phone' }));
      const reconnect = async () => {
        for (const network of networks) network.online = true;
        await settle(phone, laptop);
      };
      const disconnect = () => {
        for (const network of networks) network.online = false;
      };
      await settle(phone, laptop);
      disconnect();
      return { alice, phone, laptop, task, tag, reconnect, disconnect };
    }

    /** Checks that every device of the user, a new one too, and the server have these taggings of the pair, and the same state. */
    async function expectTaggings(user: User, devices: Replica[], taskId: Id, tagId: Id, count: number): Promise<void> {
      const expected = await serverState(server, user);
      for (const device of [...devices, await server.device(user)]) {
        expect([...device.state().taggings.values()].filter((t) => t.taskId === taskId && t.tagId === tagId)).toHaveLength(count);
        expect(device.state()).toEqual(expected);
      }
      expect(await serverTaggings(server, user, [taskId])).toEqual(expected.taggings);
    }

    test('Two devices adding the same tag', async () => {
      const { alice, phone, laptop, task, tag, reconnect } = await offlinePair();
      ok(await phone.addTag(task, tag));
      ok(await laptop.addTag(task, tag));
      await reconnect();
      await expectTaggings(alice, [phone, laptop], task, tag, 2);
      expect(tagIdsOf(phone.state(), task)).toEqual(new Set([tag]));

      // Removing it once removes both.
      ok(await laptop.removeTag(task, tag));
      await settle(phone, laptop);
      await expectTaggings(alice, [phone, laptop], task, tag, 0);
      expect([...phone.rejected(), ...laptop.rejected()]).toEqual([]);
    });

    test('One device adding a tag while the other removes it', async () => {
      const { alice, phone, laptop, task, tag, reconnect, disconnect } = await offlinePair();
      ok(await phone.addTag(task, tag));
      await reconnect();
      disconnect();
      // The phone takes it off and puts it back, not knowing that the laptop takes it off too.
      ok(await phone.removeTag(task, tag));
      ok(await phone.addTag(task, tag));
      ok(await laptop.removeTag(task, tag));
      await reconnect();
      await expectTaggings(alice, [phone, laptop], task, tag, 1);
      expect([...phone.rejected(), ...laptop.rejected()]).toEqual([]);
    });

    test('A tag deleted while an offline device uses it', async () => {
      const { alice, phone, laptop, task, tag, reconnect } = await offlinePair();
      ok(await phone.deleteTag(tag));
      ok(await laptop.addTag(task, tag));
      ok(await laptop.setTagField(tag, 'title', 'Calls'));
      // In `reconnect` the phone syncs first, so the deletion reaches the server before the laptop's changes.
      await reconnect();
      await expectTaggings(alice, [phone, laptop], task, tag, 0);
      expect(laptop.state().tags.size).toBe(0);
      expect(phone.rejected()).toEqual([]);
      expect(laptop.rejected().map((r) => [r.op.record.type, r.code])).toEqual([['tagging', 'not-found'], ['tag', 'not-found']]);
    });

    test('Losing and regaining a tagged task', async () => {
      const [alice, bob] = [await server.signUp('alice'), await server.signUp('bob')];
      const alicePhone = await server.device(alice);
      const house = ok(await alicePhone.createList('House'));
      const task = ok(await alicePhone.createTask(house, 'Paint fence'));
      await settle(alicePhone);
      const target = { kind: 'list', id: house } as const;
      await server.share(alice, target, bob, 'editor');
      const network = new Network();
      const [phone, laptop] = [await server.device(bob), await server.device(bob, { network })];
      const tag = ok(await phone.createTag({ title: 'Outdoors' }));
      ok(await phone.addTag(task, tag));
      await settle(alicePhone, phone, laptop);
      const before = phone.history(task);

      // The laptop is offline through it all, so it gets the loss and the return in one go.
      network.online = false;
      expect((await server.request('DELETE', `/api/grants/${grantOf(alicePhone, bob)}`, { token: alice.token })).status).toBe(204);
      await settle(alicePhone, phone);
      expect([phone.state().taggings.size, phone.state().tags.size]).toEqual([0, 1]);
      await server.share(alice, target, bob, 'editor');
      network.online = true;
      await settle(alicePhone, phone, laptop);

      await expectTaggings(bob, [phone, laptop], task, tag, 1);
      expect(phone.history(task)).toEqual(before);
      expect(laptop.history(task)).toEqual(before);
      expect([alicePhone.state().tags.size, alicePhone.state().taggings.size]).toEqual([0, 0]);
    });
  });

  test('Idempotent retries', async () => {
    const alice = await server.signUp('alice');
    const faults: Faults = { drop: 0, dropReply: 0.5, duplicate: 0.5, delayMs: [0, 2] };
    const created = new Set<Id>();
    const recording = (transport: Transport): Transport => ({
      ...transport,
      push: (ops) => {
        for (const op of ops) created.add(op.id);
        return transport.push(ops);
      },
    });
    const rand = seededRandom(42);
    const devices = [
      await server.device(alice, { wrap: (t) => recording(faulty(t, rand, faults)) }),
      await server.device(alice, { wrap: (t) => recording(faulty(t, rand, faults)) }),
    ];

    for (let i = 0; i < 40; i++) {
      const device = devices[i % 2] as Replica;
      const tasks = [...device.state().tasks.keys()];
      if (i % 4 === 0 || tasks.length === 0) ok(await device.createTask(alice.defaultListId, `task ${String(i)}`));
      else ok(await device.setTaskField(tasks[i % tasks.length] as Id, 'title', `rename ${String(i)}`));
      await device.sync();
    }
    Object.assign(faults, NO_FAULTS);
    await settle(...devices);
    for (const device of devices) expect(device.rejected()).toEqual([]);

    const stored = await server.db
      .select({ id: operations.id })
      .from(operations)
      .where(and(eq(operations.authorId, alice.userId), isNotNull(operations.sessionId)));
    expect(stored.length).toBe(created.size);
    expect(new Set(stored.map((op) => op.id))).toEqual(created);
  });
});
