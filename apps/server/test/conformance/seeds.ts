// Sync conformance: devices that edit, share and sync at random through lossy, repeating, delayed
// transports still converge, on the state the server's feed describes. The seeds are split over
// seeds-*.test.ts, each with its own server, so they run at the same time.
import type { Id } from '@tdl/domain';
import { replacesOf, type Operation, type Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startServer, type TestServer } from '../acceptance/harness.ts';
import { runScript, type Outcome } from './script.ts';
import { othersTagsInFeeds, serverLists, serverState, serverTaggings, serverTags } from './server-state.ts';

const STEPS = 200;

/** Every task on the device, in the Trash or not. */
const tasksOn = (replica: Replica) => [...replica.state().tasks.values(), ...replica.state().trash.tasks.values()];

/** Every tagging on the device, in the Trash or not. */
const taggingsOn = (replica: Replica) => new Map([...replica.state().taggings, ...replica.state().trash.taggings]);

/** What a history entry says of the operation it came from, taken from the operation as a device sent it. */
function asPushed(pushed: ReadonlyMap<Id, Operation>, opId: Id) {
  const op = pushed.get(opId);
  if (op === undefined) expect.fail(`no device pushed ${opId}`);
  return { hlc: op.hlc, action: op.action, replaces: replacesOf(op), change: op.meta ?? op.content };
}

/** Registers the seeded tests for each of `seeds`, on a server of their own. */
export function conformanceSeeds(seeds: number[]): void {
  describe('Sync conformance', () => {
    let server: TestServer;
    beforeAll(async () => {
      server = await startServer();
    });
    afterAll(async () => {
      await server.close();
    });

    // Each seed's script runs once, for all the tests that check its outcome.
    const runs = new Map<number, Promise<Outcome>>();
    const run = (seed: number): Promise<Outcome> => {
      let result = runs.get(seed);
      if (result === undefined) {
        result = runScript(server, seed, { users: 2, devicesPerUser: 2, steps: STEPS });
        runs.set(seed, result);
      }
      return result;
    };

    test.each(seeds)('Convergence (seed %i)', async (seed) => {
      for (const { devices } of (await run(seed)).parties) {
        const [first, ...others] = devices as [Replica, ...Replica[]];
        for (const device of devices) expect(device.pending()).toEqual([]);
        for (const other of others) expect(other.state()).toEqual(first.state());
      }
    });

    test.each(seeds)('Matches the server (seed %i)', async (seed) => {
      for (const { user, devices } of (await run(seed)).parties) {
        const [first] = devices as [Replica];
        expect(first.state()).toEqual(await serverState(server, user));
        const lists = new Map(tasksOn(first).map((task) => [task.id, task.listId]));
        expect(await serverLists(server, [...lists.keys()])).toEqual(lists);
        expect(await serverTags(server, user)).toEqual(new Map([...first.state().tags.values()].map(({ id, ownerId }) => [id, { ownerId }])));
        expect(await serverTaggings(server, user, [...lists.keys()])).toEqual(taggingsOn(first));
      }
    });

    // The states above wouldn't tell: a device leaves out a tagging whose tag it doesn't have.
    test.each(seeds)("No one is sent another user's tags (seed %i)", async (seed) => {
      await run(seed);
      expect(await othersTagsInFeeds(server)).toEqual([]);
    });

    // Users with different access hold different histories by design, so only one user's devices are compared.
    test.each(seeds)("A user's devices have the same history, as it was pushed (seed %i)", async (seed) => {
      const { parties, pushed } = await run(seed);
      for (const { devices } of parties) {
        const [first, ...others] = devices as [Replica, ...Replica[]];
        for (const { id } of tasksOn(first)) {
          const history = first.history(id);
          for (const other of others) expect(other.history(id)).toEqual(history);
          for (const entry of history) expect(entry).toMatchObject(asPushed(pushed, entry.opId));
        }
      }
    });

    test.each(seeds)('Shared records match across users (seed %i)', async (seed) => {
      const states = (await run(seed)).parties.map(({ devices }) => (devices[0] as Replica).state());
      for (const kind of ['lists', 'tasks', 'links', 'grants', 'tags', 'taggings'] as const) {
        for (const [i, mine] of states.entries()) {
          for (const theirs of states.slice(i + 1)) {
            for (const [id, record] of mine[kind]) {
              if (theirs[kind].has(id)) expect(theirs[kind].get(id), `${kind} ${id}`).toEqual(record);
            }
          }
        }
      }
    });
  });
}
