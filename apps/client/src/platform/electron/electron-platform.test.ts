import { nodeSqliteDriver } from '@tdl/device-store/node';
import { describe, expect, test } from 'vitest';
import type { TdlBridge } from './bridge.ts';
import { electronPlatform } from './electron-platform.ts';

/** A bridge as the preload gives it, over an in-memory database, recording saved tokens. */
function fakeBridge(db: TdlBridge['db'] = nodeSqliteDriver()): TdlBridge & { saved: unknown[] } {
  const saved: unknown[] = [];
  return {
    saved,
    db,
    token: {
      load: () => Promise.resolve(null),
      save: (token) => {
        saved.push(token);
        return Promise.resolve();
      },
    },
  };
}

describe('electron platform', () => {
  test('authenticates with a token', () => {
    expect(electronPlatform(fakeBridge()).auth).toBe('token');
  });

  test("opens an empty store over the bridge's database", async () => {
    const { replicaStore } = await electronPlatform(fakeBridge()).openStore();
    expect(await replicaStore.load()).toBeNull();
  });

  test('saves the token through the bridge', async () => {
    const bridge = fakeBridge();
    await electronPlatform(bridge).saveToken('t');
    expect(bridge.saved).toEqual(['t']);
  });

  test("fails to open the store when the main process couldn't open the database", async () => {
    // As the window sees it: the main process's error, wrapped by Electron's IPC.
    const unavailable = (): Promise<never> =>
      Promise.reject(
        new Error("Error invoking remote method 'tdl:db:exec': Error: storage-unavailable"),
      );
    const platform = electronPlatform(fakeBridge({ exec: unavailable, batch: unavailable }));
    await expect(platform.openStore()).rejects.toThrow('storage-unavailable');
  });
});
