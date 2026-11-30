import { newId } from '@tdl/domain';
import { MemoryStore, NetworkError, SessionError, type HttpTransportOptions, type PullPage, type Transport } from '@tdl/sync';
import { describe, expect, test, vi } from 'vitest';
import { AppController, type AppState } from '../src/app-controller.ts';
import { MemoryKeyValue, type Platform } from '../src/platform.ts';
import type { Me } from '../src/server-api.ts';
import { BASE_URL, FakeFetch } from './fake-fetch.ts';

type Mode = 'offline' | 'ok' | 'session-expired' | 'session-revoked' | 'broken';

/** A token platform in memory, whose transports answer according to `mode`. */
class TestPlatform implements Platform {
  readonly auth = 'token' as const;
  readonly store = new MemoryStore();
  readonly keyValue = new MemoryKeyValue();
  token: string | null = null;
  mode: Mode = 'offline';
  readonly transports: HttpTransportOptions[] = [];
  /** Push calls made by any transport. */
  pushes = 0;

  openStore() {
    return Promise.resolve({ replicaStore: this.store, keyValue: this.keyValue });
  }

  loadToken() {
    return Promise.resolve(this.token);
  }

  saveToken(token: string | null) {
    this.token = token;
    return Promise.resolve();
  }

  transport(options: HttpTransportOptions): Transport {
    this.transports.push(options);
    const fail = (): Error | null => {
      if (this.mode === 'offline') return new NetworkError();
      if (this.mode === 'ok') return null;
      if (this.mode === 'broken') return new Error('broken');
      return new SessionError(this.mode);
    };
    return {
      push: (ops) => {
        this.pushes += 1;
        const error = fail();
        return error === null ? Promise.resolve(ops.map((op, i) => ({ id: op.id, status: 'accepted' as const, seq: i + 1 }))) : Promise.reject(error);
      },
      pull: () => {
        const error = fail();
        const page: PullPage = { entries: [], cursor: 0, more: false };
        return error === null ? Promise.resolve(page) : Promise.reject(error);
      },
      subscribe: () => () => undefined,
      serverVersion: () => null,
    };
  }
}

const meOf = (username: string): Me => ({ userId: newId(), username, defaultListId: newId() });

/** A platform holding a replica for `me`, with `me` cached, and a stored token. */
async function storedPlatform(me: Me): Promise<TestPlatform> {
  const platform = new TestPlatform();
  await platform.store.init(me.userId, newId());
  await platform.keyValue.set('me', { ...me });
  platform.token = 'old-token';
  return platform;
}

const ready = (controller: AppController): Extract<AppState, { kind: 'ready' }> => {
  const state = controller.state();
  if (state.kind !== 'ready') throw new Error(`expected ready, got ${state.kind}`);
  return state;
};

const pendingCount = async (platform: TestPlatform): Promise<number | undefined> => (await platform.store.load())?.pending.length;

describe('AppController', () => {
  test('starts offline from a cached me and a stored replica', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });

    expect(controller.state()).toEqual({ kind: 'starting' });
    await controller.start();

    const state = ready(controller);
    expect(state.me).toEqual(alice);
    expect(state.sessionEnded).toBe(false);
    expect(state.replica.status()).toBe('offline');
    expect(platform.transports[0]).toMatchObject({ baseUrl: BASE_URL, token: 'old-token' });
  });

  test('without stored data, the server decides between ready and logged out', async () => {
    const alice = meOf('alice');
    const platform = new TestPlatform();
    platform.token = 'tok';
    platform.mode = 'ok';
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    expect(ready(controller).me).toEqual(alice);
    expect(await platform.keyValue.get('me')).toEqual(alice);
    expect((await platform.store.load())?.userId).toBe(alice.userId);

    const loggedOut = new TestPlatform();
    loggedOut.token = 'tok';
    const expired = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-expired' } });
    const other = new AppController({ baseUrl: BASE_URL, platform: loggedOut, fetch: expired.fetch });
    await other.start();
    expect(other.state()).toEqual({ kind: 'logged-out' });
  });

  test('a token platform without a token starts logged out', async () => {
    const server = new FakeFetch();
    const controller = new AppController({ baseUrl: BASE_URL, platform: new TestPlatform(), fetch: server.fetch });
    await controller.start();
    expect(controller.state()).toEqual({ kind: 'logged-out' });
    expect(server.calls).toEqual([]);
  });

  test('an expired session at start keeps the data and ends the session', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-expired' } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    expect(ready(controller).sessionEnded).toBe(true);
    expect(await platform.store.load()).not.toBeNull();
  });

  test("a session of another user at start ends the session, so this user's changes aren't pushed under it", async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.mode = 'ok';
    await platform.store.putPending({ id: newId(), hlc: '0', record: { type: 'list', id: newId() }, meta: { kind: 'createList' }, content: null });
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: meOf('bob') });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    expect(ready(controller)).toMatchObject({ me: alice, sessionEnded: true });
    expect(await platform.keyValue.get('me')).toEqual(alice);
    expect(platform.pushes).toBe(0);
  });

  test('a revoked session at start wipes the data and logs out', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-revoked' } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    expect(controller.state()).toEqual({ kind: 'logged-out' });
    expect(await platform.store.load()).toBeNull();
    expect(await platform.keyValue.get('me')).toBeNull();
    expect(platform.token).toBeNull();
  });

  test('a replica status of logged-out ends the session; revoked logs out', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const states: string[] = [];
    controller.onChange(() => {
      const state = controller.state();
      states.push(state.kind === 'ready' ? `ready${state.sessionEnded ? ' ended' : ''}` : state.kind);
    });
    const { replica } = ready(controller);

    platform.mode = 'session-expired';
    await replica.sync();
    expect(ready(controller).sessionEnded).toBe(true);

    platform.mode = 'session-revoked';
    await replica.sync();
    await vi.waitFor(() => {
      expect(controller.state()).toEqual({ kind: 'logged-out' });
    });
    expect(await platform.keyValue.get('me')).toBeNull();
    expect(platform.token).toBeNull();
    expect(states).toContain('ready ended');
    expect(states.at(-1)).toBe('logged-out');
  });

  test('logIn and signUp refuse unless logged out, before asking the server', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });

    // While starting, and once a replica is open.
    const whileStarting = controller.logIn('bob', 'secret').catch((e: unknown) => e);
    await controller.start();
    const before = ready(controller);
    const loggingIn = await controller.logIn('bob', 'secret').catch((e: unknown) => e);
    const signingUp = await controller
      .signUp({ username: 'bob', email: 'bob@example.com', password: 'secret-secret', givenName: 'Bob', familyName: '', acceptTerms: true })
      .catch((e: unknown) => e);

    for (const error of [await whileStarting, loggingIn, signingUp]) expect(error).toMatchObject({ message: 'not-logged-out' });
    expect(server.callsTo('POST /api/auth/sign-in/username')).toEqual([]);
    expect(server.callsTo('POST /api/auth/sign-up/email')).toEqual([]);
    expect(controller.state()).toBe(before);
    expect(platform.token).toBe('old-token');
  });

  test('an unexpected sync failure at start leaves the app ready, with sync stuck', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.mode = 'broken';
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const errors: unknown[] = [];
    const controller = new AppController({
      baseUrl: BASE_URL,
      platform,
      fetch: server.fetch,
      onError: (error) => errors.push(error),
    });

    await controller.start();

    const { replica } = ready(controller);
    expect(replica.status()).toBe('stuck');
    expect(replica.statusReason()).toBe('unknown');
    expect(errors).toMatchObject([{ message: 'broken' }]);
  });

  test('a failing wipe after revocation still logs out, and reports the error', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const errors: unknown[] = [];
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch, onError: (error) => errors.push(error) });
    await controller.start();
    const { replica } = ready(controller);

    platform.mode = 'session-revoked';
    const wipe = platform.store.wipe.bind(platform.store);
    let wipes = 0;
    platform.store.wipe = () => {
      wipes += 1;
      // The replica's own wipe succeeds; the controller's fails.
      return wipes === 1 ? wipe() : Promise.reject(new Error('disk-gone'));
    };
    await replica.sync();

    await vi.waitFor(() => {
      expect(controller.state()).toEqual({ kind: 'logged-out' });
    });
    expect(errors).toMatchObject([{ message: 'disk-gone' }]);
  });

  test('relays the replica changes', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    let changes = 0;
    controller.onChange(() => {
      changes += 1;
    });

    await ready(controller).replica.createList('House');
    expect(changes).toBeGreaterThan(0);
  });

  test('logging in as another user replaces the stored replica', async () => {
    const alice = meOf('alice');
    const bob = meOf('bob');
    const platform = await storedPlatform(alice);
    // Logged out of alice without the data going, e.g. the app was closed mid-logout.
    platform.token = null;
    await platform.keyValue.clear();
    await platform.store.putPending({ id: newId(), hlc: '0', record: { type: 'list', id: newId() }, meta: { kind: 'createList' }, content: null });
    const server = new FakeFetch()
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'bob-token' } })
      .on('GET /api/me', { status: 200, body: bob });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    expect(controller.state()).toEqual({ kind: 'logged-out' });

    await controller.logIn('bob', 'secret');

    expect(ready(controller).me).toEqual(bob);
    expect(platform.token).toBe('bob-token');
    const stored = await platform.store.load();
    expect(stored?.userId).toBe(bob.userId);
    expect(stored?.pending).toEqual([]);
    expect(await platform.keyValue.get('me')).toEqual(bob);
  });

  test('a token platform sends no cookies, and a cookie platform does', async () => {
    const bob = meOf('bob');
    const server = new FakeFetch()
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'bob-token' } })
      .on('GET /api/me', { status: 200, body: bob });
    const platform = new TestPlatform();
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    await controller.logIn('bob', 'secret');
    expect(server.calls.map((call) => call.init.credentials)).toEqual(['omit', 'omit']);
    expect(platform.transports.map((options) => options.credentials)).toEqual(['omit']);

    const signUpServer = new FakeFetch()
      .on('POST /api/auth/sign-up/email', { status: 200, body: {}, headers: { 'set-auth-token': 'tok' } })
      .on('GET /api/me', { status: 200, body: bob });
    const signUpController = new AppController({ baseUrl: BASE_URL, platform: new TestPlatform(), fetch: signUpServer.fetch });
    await signUpController.start();
    await signUpController.signUp({ username: 'bob', email: 'bob@example.com', password: 'p', givenName: 'Bob', familyName: 'B', acceptTerms: true });
    expect(signUpServer.calls.map((call) => call.init.credentials)).toEqual(['omit', 'omit']);

    const cookieServer = new FakeFetch().on('GET /api/me', { status: 200, body: bob });
    const cookiePlatform = new TestPlatform();
    Object.defineProperty(cookiePlatform, 'auth', { value: 'cookie' });
    const cookieController = new AppController({ baseUrl: BASE_URL, platform: cookiePlatform, fetch: cookieServer.fetch });
    await cookieController.start();
    expect(cookieServer.calls.map((call) => call.init.credentials)).toEqual(['include']);
    expect(cookiePlatform.transports.map((options) => options.credentials)).toEqual(['include']);
  });

  test('a login whose me() fails saves no token, and ends the new session', async () => {
    const platform = new TestPlatform();
    const server = new FakeFetch()
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } })
      .on('GET /api/me', { status: 500, body: { code: 'broken' } })
      .on('POST /api/auth/sign-out', { status: 200, body: {} });
    const saveToken = vi.spyOn(platform, 'saveToken');
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    await expect(controller.logIn('bob', 'secret')).rejects.toMatchObject({ status: 500 });

    expect(saveToken).not.toHaveBeenCalled();
    expect(platform.token).toBeNull();
    expect(server.callsTo('POST /api/auth/sign-out')[0]?.init.headers).toMatchObject({ authorization: 'Bearer new-token' });
    expect(controller.state()).toEqual({ kind: 'logged-out' });
  });

  test('a sign-up whose me() fails saves no token, and ends the new session', async () => {
    const platform = new TestPlatform();
    const server = new FakeFetch()
      .on('POST /api/auth/sign-up/email', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } })
      .on('GET /api/me', { status: 500, body: { code: 'broken' } })
      .on('POST /api/auth/sign-out', { status: 200, body: {} });
    const saveToken = vi.spyOn(platform, 'saveToken');
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    await expect(
      controller.signUp({ username: 'bob', email: 'bob@example.com', password: 'p', givenName: 'Bob', familyName: 'B', acceptTerms: true }),
    ).rejects.toMatchObject({ status: 500 });

    expect(saveToken).not.toHaveBeenCalled();
    expect(platform.token).toBeNull();
    expect(server.callsTo('POST /api/auth/sign-out')[0]?.init.headers).toMatchObject({ authorization: 'Bearer new-token' });
    expect(controller.state()).toEqual({ kind: 'logged-out' });
  });

  test('a login whose token cannot be saved ends the new session, and stays logged out', async () => {
    const platform = new TestPlatform();
    const server = new FakeFetch()
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } })
      .on('GET /api/me', { status: 200, body: meOf('bob') })
      .on('POST /api/auth/sign-out', { status: 200, body: {} });
    vi.spyOn(platform, 'saveToken').mockRejectedValue(new Error('keyring refused'));
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    await expect(controller.logIn('bob', 'secret')).rejects.toThrow('keyring refused');

    expect(server.callsTo('POST /api/auth/sign-out')[0]?.init.headers).toMatchObject({ authorization: 'Bearer new-token' });
    expect(controller.state()).toEqual({ kind: 'logged-out' });
    server.on('GET /api/sessions', { status: 200, body: [] });
    await controller.server().sessions();
    expect(server.callsTo('GET /api/sessions')[0]?.init.headers).not.toHaveProperty('authorization');
  });

  test("server() calls the server's API with the current session", async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch().on('GET /api/sessions', { status: 200, body: [] });
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    server.online = true;

    await expect(controller.server().sessions()).resolves.toEqual([]);
    expect(server.callsTo('GET /api/sessions')[0]?.init.headers).toMatchObject({ authorization: 'Bearer old-token' });
  });

  test('logOut() with pending operations returns unsynced and keeps the data', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch().on('POST /api/auth/sign-out', { status: 200, body: { success: true } });
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const { replica } = ready(controller);
    await replica.createList('House');
    server.online = true;

    expect(await controller.logOut()).toEqual({ kind: 'unsynced', count: 2, sessionEnded: false });

    expect(ready(controller).replica).toBe(replica);
    expect(await pendingCount(platform)).toBe(2);
    expect(platform.token).toBe('old-token');
    expect(server.callsTo('POST /api/auth/sign-out')).toEqual([]);
  });

  test("logOut('discard') wipes even when sign-out fails with a network error", async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    await ready(controller).replica.createList('House');

    expect(await controller.logOut('discard')).toEqual({ kind: 'done' });

    expect(server.callsTo('POST /api/auth/sign-out')).toHaveLength(1);
    expect(controller.state()).toEqual({ kind: 'logged-out' });
    expect(await platform.store.load()).toBeNull();
    expect(await platform.keyValue.get('me')).toBeNull();
    expect(platform.token).toBeNull();
  });

  test('logOut() without pending operations signs out and wipes', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch().on('POST /api/auth/sign-out', { status: 401, body: { code: 'session-expired' } });
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    server.online = true;

    expect(await controller.logOut()).toEqual({ kind: 'done' });
    expect(server.callsTo('POST /api/auth/sign-out')[0]?.init.headers).toMatchObject({ authorization: 'Bearer old-token' });
    expect(controller.state()).toEqual({ kind: 'logged-out' });
    expect(await platform.store.load()).toBeNull();
  });

  test("logOut('discard') wipes even when sign-out fails with a server error", async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch().on('POST /api/auth/sign-out', { status: 500, body: { code: 'internal-error' } });
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    await ready(controller).replica.createList('House');
    server.online = true;

    expect(await controller.logOut('discard')).toEqual({ kind: 'done' });

    expect(server.callsTo('POST /api/auth/sign-out')).toHaveLength(1);
    expect(controller.state()).toEqual({ kind: 'logged-out' });
    expect(await platform.store.load()).toBeNull();
    expect(await platform.keyValue.get('me')).toBeNull();
    expect(platform.token).toBeNull();
  });

  test('logInAgain as another user is refused and changes nothing', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-expired' } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const before = ready(controller);
    expect(before.sessionEnded).toBe(true);
    await before.replica.createList('House');

    server
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'bob-token' } })
      .on('GET /api/me', { status: 200, body: meOf('bob') })
      .on('POST /api/auth/sign-out', { status: 200, body: { success: true } });
    const error = await controller.logInAgain('bob', 'secret').catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 403, code: 'different-user' });
    expect(controller.state()).toBe(before);
    expect(platform.token).toBe('old-token');
    expect(await pendingCount(platform)).toBe(2);
    expect(await platform.keyValue.get('me')).toEqual(alice);
    // The session just made for the other user is ended, not left behind.
    expect(server.callsTo('POST /api/auth/sign-out')[0]?.init.headers).toMatchObject({ authorization: 'Bearer bob-token' });
  });

  test('logInAgain whose token cannot be saved ends the new session and changes nothing', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-expired' } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const before = ready(controller);

    server
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } })
      .on('GET /api/me', { status: 200, body: alice })
      .on('POST /api/auth/sign-out', { status: 200, body: { success: true } });
    vi.spyOn(platform, 'saveToken').mockRejectedValue(new Error('keyring refused'));
    await expect(controller.logInAgain('alice', 'secret')).rejects.toThrow('keyring refused');

    expect(controller.state()).toBe(before);
    expect(server.callsTo('POST /api/auth/sign-out')[0]?.init.headers).toMatchObject({ authorization: 'Bearer new-token' });
    server.on('GET /api/sessions', { status: 200, body: [] });
    await controller.server().sessions();
    expect(server.callsTo('GET /api/sessions')[0]?.init.headers).toMatchObject({ authorization: 'Bearer old-token' });
  });

  test('logInAgain as the same user keeps the replica, with the new session, and syncs the queued changes', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-expired' } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    await ready(controller).replica.createList('House');

    server
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } })
      .on('GET /api/me', { status: 200, body: alice });
    platform.mode = 'ok';
    await controller.logInAgain('alice', 'secret');

    const state = ready(controller);
    expect(state.sessionEnded).toBe(false);
    expect(state.replica.pending()).toEqual([]);
    expect(state.replica.status()).toBe('ok');
    expect(platform.token).toBe('new-token');
    expect(platform.transports.at(-1)).toMatchObject({ token: 'new-token' });
  });

  test('edits made while logging in again are kept in the open replica', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-expired' } });
    const made: string[] = [];
    let editing = false;
    const edit = async (): Promise<void> => {
      if (!editing) return;
      const title = `Shed ${String(made.length)}`;
      made.push(title);
      await ready(controller).replica.createList(title);
    };
    const controller = new AppController({
      baseUrl: BASE_URL,
      platform,
      fetch: async (url, init) => {
        if (url.endsWith('/api/auth/sign-in/username')) await edit();
        return server.fetch(url, init);
      },
    });
    await controller.start();

    // Edits land while signing in, and just after anything reads the store, as a save on the page might.
    const load = platform.store.load.bind(platform.store);
    platform.store.load = async () => {
      const stored = await load();
      await edit();
      return stored;
    };
    server
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } })
      .on('GET /api/me', { status: 200, body: alice });
    platform.mode = 'ok';
    editing = true;
    await controller.logInAgain('alice', 'secret');
    editing = false;

    const { replica } = ready(controller);
    expect(made.length).toBeGreaterThan(0);
    expect([...replica.state().lists.values()].map((list) => list.title)).toEqual(expect.arrayContaining(made));
    expect(replica.pending()).toEqual([]);
  });

  test('once the session ends in place, edits stay on the device until logInAgain syncs them', async () => {
    const alice = meOf('alice');
    const platform = new TestPlatform();
    platform.token = 'old-token';
    platform.mode = 'ok';
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const { replica } = ready(controller);

    // A live edit is pushed; the server says the session has ended.
    platform.mode = 'session-expired';
    await replica.createList('House');
    await vi.waitFor(() => {
      expect(ready(controller).sessionEnded).toBe(true);
    });
    const pushes = platform.pushes;

    // Nothing more is sent: on the web, the cookie may by now be another user's.
    platform.mode = 'ok';
    await replica.createList('Shed');
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    expect(platform.pushes).toBe(pushes);
    expect(await pendingCount(platform)).toBe(4);

    server.on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } });
    await controller.logInAgain('alice', 'secret');
    expect(ready(controller).replica.pending()).toEqual([]);
    expect(await pendingCount(platform)).toBe(0);
  });
});

