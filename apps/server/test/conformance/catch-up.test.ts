// Sync conformance: a device that was offline for 2,000 changes catches up. In its own file because
// it is the longest of the conformance tests, so the others run at the same time.
import type { Id } from '@tdl/domain';
import { seededRandom, type Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, settle, startServer, type TestServer, type User } from '../acceptance/harness.ts';
import { faulty, NO_FAULTS, type Faults } from './faulty-transport.ts';
import { serverState } from './server-state.ts';

describe('Sync conformance', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** A device whose transport's faults the test can switch on and off. */
  async function faultyDevice(user: User, faults: Faults, seed: number, network = new Network()): Promise<Replica> {
    const rand = seededRandom(seed);
    return server.device(user, { network, wrap: (transport) => faulty(transport, rand, faults) });
  }

  test('Catch-up', { timeout: 60_000 }, async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const house = ok(await alicePhone.createList('House'));
    const secret = ok(await alicePhone.createTask(alice.defaultListId, 'Secret'));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'editor');
    await server.share(alice, { kind: 'task', id: secret }, bob, 'viewer');

    const faults: Faults = { ...NO_FAULTS };
    const network = new Network();
    const bobPhone = await faultyDevice(bob, faults, 7, network);
    await settle(alicePhone, bobPhone);
    network.online = false;

    // 2,000 changes while bob is away, with "Secret" unshared and shared again along the way (ending
    // unshared), so forgets fall between operations across many pages.
    const tasks: Id[] = [];
    for (let i = 0; i < 100; i++) tasks.push(ok(await alicePhone.createTask(house, `task ${String(i)}`)));
    for (let i = 0; i < 1800; i++) {
      const id = i % 10 === 0 ? secret : (tasks[i % tasks.length] as Id);
      ok(await alicePhone.setTaskField(id, i % 2 === 0 ? 'title' : 'notes', `change ${String(i)}`));
      if (i % 360 === 359) {
        await settle(alicePhone);
        const grant = [...alicePhone.state().grants.values()].find((g) => g.target.id === secret);
        if (grant === undefined) await server.share(alice, { kind: 'task', id: secret }, bob, 'viewer');
        else expect((await server.request('DELETE', `/api/grants/${grant.id}`, { token: alice.token })).status).toBe(204);
      }
    }
    await settle(alicePhone);

    // Bob reconnects through a transport that loses and repeats requests.
    network.online = true;
    Object.assign(faults, { drop: 0.2, dropReply: 0.2, duplicate: 0.2, delayMs: [0, 2] });
    for (let attempt = 0; attempt < 100 && (attempt === 0 || bobPhone.status() !== 'ok'); attempt++) await bobPhone.sync();
    expect(bobPhone.status()).toBe('ok');

    expect(bobPhone.state().tasks.has(secret)).toBe(false);
    expect(bobPhone.state()).toEqual((await server.device(bob)).state());
    expect(bobPhone.state()).toEqual(await serverState(server, bob));
    for (const id of tasks) expect(bobPhone.state().tasks.get(id)).toEqual(alicePhone.state().tasks.get(id));
  });
});
