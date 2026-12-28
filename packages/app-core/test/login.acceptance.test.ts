import { newId } from '@tdl/domain';
import { MemoryStore, SessionError, type Operation } from '@tdl/sync';
import { describe, expect, test, vi } from 'vitest';
import { AppController, type AppState } from '../src/app-controller.ts';
import { MemoryKeyValue, type Platform } from '../src/platform.ts';
import { BASE_URL, FakeFetch } from './fake-fetch.ts';

const ready = (controller: AppController): Extract<AppState, { kind: 'ready' }> => {
  const state = controller.state();
  if (state.kind !== 'ready') throw new Error(`expected ready, got ${state.kind}`);
  return state;
};

describe('Login', () => {
  // Here rather than in the browser, where a deletion can't be made to fail.
  test('Discarded changes never come back', async () => {
    const store = new MemoryStore();
    const keyValue = new MemoryKeyValue();
    const pushed: Operation[] = [];
    let expired = false;
    const platform: Platform = {
      auth: 'cookie',
      device: null,
      openStore: () => Promise.resolve({ replicaStore: store, keyValue }),
      loadToken: () => Promise.resolve(null),
      saveToken: () => Promise.resolve(),
      transport: () => ({
        push: (ops) => {
          if (expired) return Promise.reject(new SessionError('session-expired'));
          pushed.push(...ops);
          return Promise.resolve(ops.map((op, i) => ({ id: op.id, status: 'accepted' as const, seq: i + 1 })));
        },
        pull: (after) => (expired ? Promise.reject(new SessionError('session-expired')) : Promise.resolve({ entries: [], cursor: after, more: false })),
        subscribe: () => () => undefined,
        serverVersion: () => null,
      }),
    };
    const server = new FakeFetch()
      .on('POST /api/auth/sign-in/username', { status: 200, body: {} })
      .on('POST /api/auth/sign-out', { status: 200, body: { success: true } })
      .on('GET /api/me', { status: 200, body: { userId: newId(), username: 'alice', defaultListId: newId() } });
    const open = async (): Promise<AppController> => {
      const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
      await controller.start();
      return controller;
    };

    // Given "alice" chose "Discard and log out", and deleting the device's data failed
    const before = await open();
    expired = true;
    await ready(before).replica.createList('Discarded');
    expect((await before.logOut()).kind).toBe('unsynced');
    vi.spyOn(store, 'wipe').mockRejectedValueOnce(new Error('disk-gone'));
    await expect(before.logOut('discard')).rejects.toThrow('disk-gone');
    expect((await store.load())?.pending).not.toEqual([]);

    // When the app is restarted and she logs in again
    const after = await open();
    expect(after.state()).toEqual({ kind: 'logged-out' });
    expired = false;
    await after.logIn('alice', 'secret');

    // Then the discarded changes are gone, and never sync
    const { replica } = ready(after);
    expect(replica.state().lists.size).toBe(0);
    await replica.createList('House');
    await replica.sync();
    expect(pushed.map((op) => op.content?.value)).toContain('House');
    expect(pushed.map((op) => op.content?.value)).not.toContain('Discarded');
  });
});
