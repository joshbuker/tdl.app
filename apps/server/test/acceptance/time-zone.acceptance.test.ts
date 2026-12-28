import { AppController, MemoryKeyValue, type AppState, type Platform } from '@tdl/app-core';
import { createHttpTransport, MemoryStore } from '@tdl/sync';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { PASSWORD, ok, presetShown, settle, startServer, type TestServer } from './harness.ts';

/** A native app's platform (bearer tokens) over a store in memory. */
function tokenPlatform(): Platform {
  const keyValue = new MemoryKeyValue();
  const store = new MemoryStore();
  let token: string | null = null;
  return {
    auth: 'token',
    device: null,
    openStore: () => Promise.resolve({ replicaStore: store, keyValue }),
    loadToken: () => Promise.resolve(token),
    saveToken: (t) => {
      token = t;
      return Promise.resolve();
    },
    transport: (options) => createHttpTransport(options),
  };
}

const ready = (controller: AppController): Extract<AppState, { kind: 'ready' }> => {
  const state = controller.state();
  if (state.kind !== 'ready') throw new Error(`expected ready, got ${state.kind}`);
  return state;
};

describe('Time zone', () => {
  let server: TestServer;
  const controllers: AppController[] = [];
  beforeAll(async () => {
    server = await startServer();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    for (const controller of controllers) controller.close();
    await server.close();
  });

  test('Invalid time zone', async () => {
    // When the user sets their time zone to "Mars/Olympus"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const result = await phone.setSetting('timeZone', 'Mars/Olympus');

    // Then it is rejected, by the app and by the server
    expect(result).toEqual({ ok: false, errors: [{ field: 'timeZone', code: 'invalid' }] });
    const pushed = await server.push(alice, { type: 'settings', id: alice.userId }, { meta: null, content: { field: 'timeZone', value: 'Mars/Olympus', replaces: null } });
    expect(pushed.status).toBe('rejected');
  });

  test("UTC when the time zone can't be detected", async () => {
    // Given the device's time zone can't be detected
    vi.spyOn(Temporal.Now, 'timeZoneId').mockImplementation(() => {
      throw new Error('no time zone');
    });

    // When "carol" signs up
    const app = new AppController({
      baseUrl: server.url,
      platform: tokenPlatform(),
      // Like a browser or webview, send the Origin that sign-up requires.
      fetch: (url, init) => fetch(url, { ...init, headers: { ...init.headers, origin: server.origin } }),
    });
    controllers.push(app);
    await app.start();
    await app.signUp({ username: 'carol', email: 'carol@example.com', password: PASSWORD, givenName: 'Carol', familyName: 'Example', acceptTerms: true });

    // Then her time zone is UTC, on the server too
    expect(app.settings().timeZone).toBe('UTC');
    const { replica } = ready(app);
    await settle(replica);
    expect(replica.state().settings.get('timeZone')).toBe('UTC');
  });

  test("Today follows the user's time zone", async () => {
    // Given the user's time zone is Tokyo and it is 23:30 on Monday in Tokyo (14:30 Monday UTC)
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const task = ok(await phone.createTask(alice.defaultListId, 'Call plumber'));
    // And a task is scheduled for Tuesday
    ok(await phone.setTaskField(task, 'schedule', '2026-11-17'));
    await settle(phone);

    // Then the task does not count as today's, even though it is already Monday 14:30 in UTC
    const monday = '2026-11-16T14:30:00Z';
    expect(presetShown(phone, alice, 'today', monday, {}, 'Asia/Tokyo').tasks).toEqual([]);
    // (it is Tuesday in Tokyo half an hour later)
    expect(presetShown(phone, alice, 'today', '2026-11-16T15:00:00Z', {}, 'Asia/Tokyo').tasks.map((t) => t.title)).toEqual(['Call plumber']);
  });
});
