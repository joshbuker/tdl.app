// Sync conformance: devices that edit, share and sync at random through lossy, repeating, delayed
// transports still converge, on the state the server's feed describes. The seeds are split over
// seeds-*.test.ts, each with its own server, so they run at the same time.
import type { Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startServer, type TestServer } from '../acceptance/harness.ts';
import { runScript, type Party } from './script.ts';
import { serverState } from './server-state.ts';

const STEPS = 200;

/** Registers the three seeded tests for each of `seeds`, on a server of their own. */
export function conformanceSeeds(seeds: number[]): void {
  describe('Sync conformance', () => {
    let server: TestServer;
    beforeAll(async () => {
      server = await startServer();
    });
    afterAll(async () => {
      await server.close();
    });

    // Each seed's script runs once, for both the tests that check its outcome.
    const runs = new Map<number, Promise<Party[]>>();
    const run = (seed: number): Promise<Party[]> => {
      let result = runs.get(seed);
      if (result === undefined) {
        result = runScript(server, seed, { users: 2, devicesPerUser: 2, steps: STEPS });
        runs.set(seed, result);
      }
      return result;
    };

    test.each(seeds)('Convergence (seed %i)', async (seed) => {
      for (const { devices } of await run(seed)) {
        const [first, ...others] = devices as [Replica, ...Replica[]];
        for (const device of devices) expect(device.pending()).toEqual([]);
        for (const other of others) expect(other.state()).toEqual(first.state());
      }
    });

    test.each(seeds)('Matches the server (seed %i)', async (seed) => {
      for (const { user, devices } of await run(seed)) {
        const [first] = devices as [Replica];
        expect(first.state()).toEqual(await serverState(server, user));
      }
    });

    test.each(seeds)('Shared records match across users (seed %i)', async (seed) => {
      const states = (await run(seed)).map(({ devices }) => (devices[0] as Replica).state());
      for (const kind of ['lists', 'tasks', 'links', 'grants'] as const) {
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
