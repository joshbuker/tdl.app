import { deviceField, deviceInfos, newId, type DeviceInfo, type Id } from '@tdl/domain';
import { deviceOf, MemoryStore, NetworkError, SessionError, type FetchLike, type HttpTransportOptions, type Operation, type PullPage, type RejectedOp, type ReplicaStore, type Transport } from '@tdl/sync';
import { describe, expect, test, vi } from 'vitest';
import { AppController, type AppState } from '../src/app-controller.ts';
import type { PageMemoryView } from '../src/page-memory.ts';
import { MemoryKeyValue, type Platform } from '../src/platform.ts';
import type { Me } from '../src/server-api.ts';
import { BASE_URL, FakeFetch } from './fake-fetch.ts';
import { ManualIdle } from './search-fixtures.ts';

type Mode = 'offline' | 'ok' | 'session-expired' | 'session-revoked' | 'broken';

/** A token platform in memory, whose transports answer according to `mode`. */
class TestPlatform implements Platform {
  readonly auth = 'token' as const;
  /** What this device is; null writes nothing, so most tests see only the operations they make. */
  device: DeviceInfo | null = null;
  readonly store = new MemoryStore();
  readonly keyValue = new MemoryKeyValue();
  token: string | null = null;
  mode: Mode = 'offline';
  readonly transports: HttpTransportOptions[] = [];
  /** Push calls made by any transport. */
  pushes = 0;
  /** The operations those pushes sent. */
  readonly pushed: Operation[] = [];
  /** Which operations the server refuses. */
  refuses: (op: Operation) => boolean = () => false;
  /** While set, pulls wait for it (and fail if it rejects). */
  pullGate: Promise<void> | null = null;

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
        if (error === null) this.pushed.push(...ops);
        return error === null ? Promise.resolve(ops.map((op, i) => (this.refuses(op) ? { id: op.id, status: 'rejected' as const, code: 'invalid' as const } : { id: op.id, status: 'accepted' as const, seq: i + 1 }))) : Promise.reject(error);
      },
      pull: () => {
        const error = fail();
        const page: PullPage = { entries: [], cursor: 0, more: false };
        if (error !== null) return Promise.reject(error);
        return this.pullGate === null ? Promise.resolve(page) : this.pullGate.then(() => page);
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
    await platform.store.putPending([{ id: newId(), action: newId(), hlc: '0', record: { type: 'list', id: newId() }, meta: { kind: 'createList' }, content: null }]);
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
    await platform.store.putPending([{ id: newId(), action: newId(), hlc: '0', record: { type: 'list', id: newId() }, meta: { kind: 'createList' }, content: null }]);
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

describe('AppController logging out during a sync', () => {
  const users = { alice: meOf('alice'), bob: meOf('bob') };
  type Name = keyof typeof users;

  /** Until opened, holds whatever waits for it. */
  function gate() {
    let open = (): void => undefined;
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { opened, open: () => { open(); } };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  /**
   * One device that alice and then bob log in to. Requests are made under the session as the
   * platform sends it: the browser's cookie at the time, or the token the transport was made with.
   */
  function sharedDevice(auth: Platform['auth'], store: ReplicaStore = new MemoryStore()) {
    let cookie: Name | null = null;
    const revoked = new Set<Name>();
    const keyValue = new MemoryKeyValue();
    const accepted: { as: Name; op: Operation }[] = [];
    const errors: unknown[] = [];
    let savedToken: string | null = null;
    const device = {
      auth,
      store,
      keyValue,
      accepted,
      errors,
      /** What this device is; null, unless a test is about recording it. */
      info: null as DeviceInfo | null,
      pushWaits: null as Promise<void> | null,
      pullWaits: null as Promise<void> | null,
      page: (after: number): PullPage => ({ entries: [], cursor: after, more: false }),
      pushes: 0,
      pulls: 0,
      revoke: (name: Name) => revoked.add(name),
      /** Whether syncs answer that the session expired, until the next login. */
      expired: false,
      signOuts: 0,
      signOutWaits: null as Promise<void> | null,
      signOutSignal: undefined as { readonly aborted: boolean } | undefined,
      signOutAnswer: 'ok' as 'ok' | 'unreachable' | 401 | 500,
      signInWaits: null as Promise<void> | null,
      signInAnswer: 'ok' as 'ok' | 'unreachable',
      signInSignal: undefined as { readonly aborted: boolean } | undefined,
      meAnswer: 'ok' as 'ok' | 'unreachable',
      /** The paths of the requests made, syncs aside. */
      requests: [] as string[],
    };
    const nameOf = (token: string | undefined): Name | null => (token === 'alice-token' ? 'alice' : token === 'bob-token' ? 'bob' : null);
    const fetch: FetchLike = (url, init) => {
      const name = auth === 'cookie' ? cookie : nameOf(init.headers.authorization?.replace('Bearer ', ''));
      const reply = (status: number, body: unknown, token: string | null = null) => Promise.resolve({ status, headers: { get: (header: string) => (header === 'set-auth-token' ? token : null) }, json: () => Promise.resolve(body) });
      device.requests.push(url.slice(BASE_URL.length));
      if (url.endsWith('/api/me') && device.meAnswer !== 'ok') return Promise.reject(new TypeError('fetch failed'));
      if (url.endsWith('/api/me')) return name === null ? reply(401, { code: 'session-expired' }) : reply(200, users[name]);
      if (url.endsWith('/api/auth/sign-out')) {
        device.signOuts += 1;
        device.signOutSignal = init.signal;
        const answer = device.signOutAnswer;
        if (answer === 'unreachable') return Promise.reject(new TypeError('fetch failed'));
        return (device.signOutWaits ?? Promise.resolve()).then(() => {
          if (answer !== 'ok') return reply(answer, { code: 'refused' });
          cookie = null;
          return reply(200, { success: true });
        });
      }
      if (url.endsWith('/api/auth/sign-in/username') || url.endsWith('/api/auth/sign-up/email')) {
        const { username } = JSON.parse(init.body ?? '{}') as { username: Name };
        device.signInSignal = init.signal;
        return (device.signInWaits ?? Promise.resolve()).then(() => {
          if (device.signInAnswer !== 'ok') return Promise.reject(new TypeError('fetch failed'));
          device.expired = false;
          cookie = username;
          return reply(200, {}, `${username}-token`);
        });
      }
      return Promise.reject(new TypeError('fetch failed'));
    };
    const platform: Platform = {
      auth,
      get device() {
        return device.info;
      },
      openStore: () => Promise.resolve({ replicaStore: store, keyValue }),
      loadToken: () => Promise.resolve(savedToken),
      saveToken: (token) => {
        savedToken = token;
        return Promise.resolve();
      },
      transport: (options) => {
        // The session is read when a request is sent; whether it's revoked, when it's answered.
        const session = (): Name | null => (auth === 'cookie' ? cookie : nameOf(options.token));
        const check = (name: Name | null): Name => {
          if (name === null || device.expired) throw new SessionError('session-expired');
          if (revoked.has(name)) throw new SessionError('session-revoked');
          return name;
        };
        return {
          push: async (operations) => {
            device.pushes += 1;
            const as = check(session());
            for (const op of operations) accepted.push({ as, op });
            await device.pushWaits;
            check(as);
            return operations.map((op, i) => ({ id: op.id, status: 'accepted' as const, seq: i + 1 }));
          },
          pull: async (after) => {
            device.pulls += 1;
            const as = check(session());
            const page = as === 'alice' ? device.page(after) : { entries: [], cursor: after, more: false };
            await device.pullWaits;
            check(as);
            return page;
          },
          subscribe: () => () => undefined,
          serverVersion: () => null,
        };
      },
    };
    /** The app closed and opened again: a new controller over the same device. */
    const restart = () => new AppController({ baseUrl: BASE_URL, platform, fetch, onError: (error) => errors.push(error) });
    return { ...device, device, controller: restart(), restart };
  }

  /** What alice's history sends: a list of hers, far along the feed. */
  const alicesPage = (): PullPage => {
    const id = newId();
    const op = { id, action: id, hlc: '000001700000000:000000:x', record: { type: 'list' as const, id: newId() }, meta: { kind: 'createList' as const }, content: null, seq: 90, authorId: users.alice.userId };
    return { entries: [{ kind: 'op', id: 90, op }], cursor: 90, more: false };
  };

  /** Bob's replica, untouched by alice's: nothing of hers stored, and his own place in the feed. */
  const expectBobsAlone = async ({ store, controller, accepted, errors }: ReturnType<typeof sharedDevice>): Promise<void> => {
    expect(ready(controller).me).toEqual(users.bob);
    expect(await store.load()).toMatchObject({ userId: users.bob.userId, cursor: 0, confirmed: [], pending: [], rejected: [] });
    expect(accepted.filter(({ as }) => as === 'bob')).toEqual([]);
    expect(errors).toEqual([]);
  };

  describe.each(['cookie', 'token'] as const)('on a %s platform', (auth) => {
    test('a late push answer reaches neither the next user nor their session', async () => {
      const shared = sharedDevice(auth);
      const { controller, device } = shared;
      await controller.start();
      await controller.logIn('alice', 'secret');
      const { replica } = ready(controller);
      const answer = gate();
      device.pushWaits = answer.opened;
      await replica.createList('House');
      await vi.waitFor(() => { expect(device.pushes).toBe(1); });
      await replica.createList('Private');

      await controller.logOut('discard');
      await controller.logIn('bob', 'secret');
      answer.open();
      await settle();

      await expectBobsAlone(shared);
      expect(device.pushes).toBe(1);
    });

    test("a late pull doesn't move the next user's place in the feed", async () => {
      const shared = sharedDevice(auth);
      const { controller, device } = shared;
      await controller.start();
      await controller.logIn('alice', 'secret');
      const answer = gate();
      device.pullWaits = answer.opened;
      device.page = alicesPage;
      const before = device.pulls;
      void ready(controller).replica.sync();
      await vi.waitFor(() => { expect(device.pulls).toBe(before + 1); });

      expect(await controller.logOut()).toEqual({ kind: 'done' });
      device.pullWaits = null;
      await controller.logIn('bob', 'secret');
      answer.open();
      await settle();

      await expectBobsAlone(shared);
    });

    test("a late session-revoked doesn't wipe the next user's data", async () => {
      const shared = sharedDevice(auth);
      const { controller, device } = shared;
      await controller.start();
      await controller.logIn('alice', 'secret');
      const answer = gate();
      device.pullWaits = answer.opened;
      const before = device.pulls;
      void ready(controller).replica.sync();
      await vi.waitFor(() => { expect(device.pulls).toBe(before + 1); });

      await controller.logOut();
      device.pullWaits = null;
      await controller.logIn('bob', 'secret');
      device.revoke('alice');
      answer.open();
      await settle();

      await expectBobsAlone(shared);
    });

    test("logging out while only the device's description is unanswered leaves the next user alone", async () => {
      const shared = sharedDevice(auth);
      const { controller, device } = shared;
      device.info = { kind: 'browser', browser: 'Firefox', os: 'Linux' };
      await controller.start();
      const answer = gate();
      device.pushWaits = answer.opened;
      await controller.logIn('alice', 'secret');
      await vi.waitFor(() => { expect(device.pushes).toBe(1); });

      // Nothing the user made is unsynced, so it doesn't ask.
      expect(await controller.logOut()).toEqual({ kind: 'done' });
      device.info = null;
      await controller.logIn('bob', 'secret');
      answer.open();
      await settle();

      await expectBobsAlone(shared);
    });
  });

  test('a purge in progress ends before the data goes', async () => {
    // As the SQLite store does, it reads what to drop first, and sets the cursor later.
    const store = new MemoryStore();
    const shared = sharedDevice('token', store);
    const { controller, device } = shared;
    await controller.start();
    await controller.logIn('alice', 'secret');
    const reading = gate();
    const purge = store.purge.bind(store);
    const purging = vi.spyOn(store, 'purge').mockImplementation(async (record, cursor) => {
      await reading.opened;
      await purge(record, cursor);
    });
    device.page = () => ({ entries: [{ kind: 'purge', id: 91, record: { type: 'list', id: newId() } }], cursor: 91, more: false });
    void ready(controller).replica.sync();
    await vi.waitFor(() => { expect(purging).toHaveBeenCalledTimes(1); });

    const loggedOut = controller.logOut();
    await settle();
    expect((await store.load())?.userId).toBe(users.alice.userId);
    reading.open();
    await loggedOut;
    await controller.logIn('bob', 'secret');
    await settle();

    await expectBobsAlone(shared);
  });

  test('an edit still being stored is counted, so logging out asks first', async () => {
    const store = new MemoryStore();
    const { controller } = sharedDevice('token', store);
    await controller.start();
    await controller.logIn('alice', 'secret');
    const landing = gate();
    const putPending = store.putPending.bind(store);
    vi.spyOn(store, 'putPending').mockImplementation(async (ops) => {
      await landing.opened;
      await putPending(ops);
    });
    const saving = ready(controller).replica.createList('House');
    expect(await controller.logOut()).toMatchObject({ kind: 'unsynced', count: 2 });
    landing.open();
    await saving;
  });

  test.each([undefined, 'discard'] as const)("logging out twice (%s) is one logout, so the second can't wipe the next user's data", async (choice) => {
    const shared = sharedDevice('cookie');
    const { controller, device } = shared;
    await controller.start();
    await controller.logIn('alice', 'secret');
    const answer = gate();
    device.signOutWaits = answer.opened;
    const first = controller.logOut(choice);
    const second = controller.logOut(choice);
    await settle();
    const third = controller.logOut(choice);
    answer.open();
    expect(await first).toEqual({ kind: 'done' });
    await controller.logIn('bob', 'secret');
    expect(await Promise.all([second, third])).toEqual([{ kind: 'done' }, { kind: 'done' }]);
    await settle();
    await expectBobsAlone(shared);
    expect(device.signOuts).toBe(1);
  });

  test("a logout that was waiting for a held change leaves the next user's data alone", async () => {
    const shared = sharedDevice('cookie');
    const { controller } = shared;
    await controller.start();
    await controller.logIn('alice', 'secret');
    const { undo } = ready(controller);
    const held = gate();
    vi.spyOn(undo, 'apply').mockResolvedValueOnce(undefined).mockImplementationOnce(() => held.opened);
    const first = controller.logOut();
    const second = controller.logOut();
    await first;
    await controller.logIn('bob', 'secret');
    held.open();
    expect(await second).toEqual({ kind: 'done' });
    await expectBobsAlone(shared);
  });

  test('a sync the server never answers holds the warning up for 5 seconds at most', async () => {
    const { controller, device } = sharedDevice('token');
    await controller.start();
    await controller.logIn('alice', 'secret');
    device.pushWaits = new Promise(() => undefined);
    await ready(controller).replica.createList('House');
    vi.useFakeTimers();
    try {
      let result: unknown = null;
      void controller.logOut().then((r) => (result = r));
      await vi.advanceTimersByTimeAsync(4_999);
      expect(result).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(result).toEqual({ kind: 'unsynced', count: 2, sessionEnded: false });
      expect(controller.state().kind).toBe('ready');
      expect(device.signOuts).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a session found to have ended while syncing before logging out is reported', async () => {
    const { controller, device } = sharedDevice('token');
    await controller.start();
    await controller.logIn('alice', 'secret');
    device.expired = true;
    await ready(controller).replica.createList('House');
    expect(await controller.logOut()).toEqual({ kind: 'unsynced', count: 2, sessionEnded: true });
  });

  test('a held edit still being stored is counted too', async () => {
    const store = new MemoryStore();
    const { controller, device } = sharedDevice('token', store);
    await controller.start();
    await controller.logIn('alice', 'secret');
    device.expired = true; // So it can't sync instead.
    const { replica, undo } = ready(controller);
    const landing = gate();
    const putHeld = store.putHeld.bind(store);
    vi.spyOn(store, 'putHeld').mockImplementation(async (action, ops) => {
      await landing.opened;
      await putHeld(action, ops);
    });
    const saving = undo.edit({ key: 'notices.listCreated' }, (options) => replica.createList('House', options));
    const loggingOut = controller.logOut();
    await settle();
    landing.open();
    await saving;
    expect(await loggingOut).toMatchObject({ kind: 'unsynced', count: 2 });
  });

  test("a held edit that can't be applied keeps the user logged in, unless they discard", async () => {
    const store = new MemoryStore();
    const { controller } = sharedDevice('token', store);
    await controller.start();
    await controller.logIn('alice', 'secret');
    const { replica, undo } = ready(controller);
    await undo.edit({ key: 'notices.listCreated' }, (options) => replica.createList('House', options));
    vi.spyOn(store, 'releaseHeld').mockRejectedValue(new Error('store-full'));
    await expect(controller.logOut()).rejects.toThrow('store-full');
    expect(controller.state().kind).toBe('ready');
    expect(await controller.logOut('discard')).toEqual({ kind: 'done' });
  });

  test('a held sharing request the server never answers holds logging out up for 5 seconds at most', async () => {
    const { controller } = sharedDevice('cookie');
    await controller.start();
    await controller.logIn('alice', 'secret');
    vi.spyOn(ready(controller).undo, 'apply').mockReturnValue(new Promise(() => undefined));
    vi.useFakeTimers();
    try {
      const loggedOut = controller.logOut();
      await vi.advanceTimersByTimeAsync(4_999);
      expect(controller.state().kind).toBe('ready');
      await vi.advanceTimersByTimeAsync(1);
      expect(controller.state()).toEqual({ kind: 'logged-out' });
      expect(await loggedOut).toEqual({ kind: 'done' });
    } finally {
      vi.useRealTimers();
    }
  });

  test('logging out while logging in again is being stored ends logged out, with nothing left', async () => {
    const { controller, device, store, keyValue } = sharedDevice('token');
    await controller.start();
    await controller.logIn('alice', 'secret');
    device.expired = true;
    await ready(controller).replica.sync();
    const storing = gate();
    const set = keyValue.set.bind(keyValue);
    const setting = vi.spyOn(keyValue, 'set').mockImplementation(async (key, value) => {
      await storing.opened;
      await set(key, value);
    });
    const again = controller.logInAgain('alice', 'secret');
    await vi.waitFor(() => {
      expect(setting).toHaveBeenCalled();
    });
    const out = controller.logOut('discard');
    await settle();
    storing.open();
    await Promise.all([again, out]);
    expect(controller.state()).toEqual({ kind: 'logged-out' });
    expect(await keyValue.get('me')).toBeNull();
    expect(await store.load()).toBeNull();
  });

  test('a sign-out the server never answers is cancelled after 5 seconds, and the data goes', async () => {
    const shared = sharedDevice('cookie');
    const { controller, device, store } = shared;
    await controller.start();
    await controller.logIn('alice', 'secret');
    device.signOutWaits = new Promise(() => undefined);
    vi.useFakeTimers();
    try {
      const loggedOut = controller.logOut();
      await vi.advanceTimersByTimeAsync(4_999);
      expect(controller.state().kind).toBe('ready');
      expect(device.signOutSignal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await loggedOut).toEqual({ kind: 'done' });
      expect(device.signOutSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    expect(controller.state()).toEqual({ kind: 'logged-out' });
    expect(await store.load()).toBeNull();
  });

  describe('logging in again after "Log out and discard" failed to delete the data', () => {
    async function failedDiscard() {
      const shared = sharedDevice('token');
      const { controller, device, store } = shared;
      await controller.start();
      await controller.logIn('alice', 'secret');
      const { replica } = ready(controller);
      device.expired = true;
      await replica.sync();
      expect(ready(controller).sessionEnded).toBe(true);
      await replica.createList('Discarded');
      const wiping = vi.spyOn(store, 'wipe').mockRejectedValueOnce(new Error('disk-gone'));
      await expect(controller.logOut('discard')).rejects.toThrow('disk-gone');
      return { ...shared, wiping };
    }

    test('finishes deleting it, then opens a fresh replica that takes edits', async () => {
      const { controller, accepted } = await failedDiscard();
      await controller.logInAgain('alice', 'secret');
      const state = ready(controller);
      expect(state.sessionEnded).toBe(false);
      expect([...state.replica.state().lists.values()].map((l) => l.title)).toEqual([]);
      await state.replica.createList('House');
      await vi.waitFor(() => {
        expect(accepted.map(({ op }) => op.content?.value)).toContain('House');
      });
      // What she chose to discard never syncs.
      expect(accepted.map(({ op }) => op.content?.value)).not.toContain('Discarded');
    });

    test('if deleting fails again, it says so and nothing changes', async () => {
      const { controller, wiping } = await failedDiscard();
      const before = controller.state();
      wiping.mockRejectedValueOnce(new Error('disk-still-gone'));
      await expect(controller.logInAgain('alice', 'secret')).rejects.toThrow('disk-still-gone');
      expect(controller.state()).toEqual(before);
      expect(await controller.logOut('discard')).toEqual({ kind: 'done' });
    });
  });

  test('a wipe that fails leaves a replica that refuses edits, and logging out again works', async () => {
    const shared = sharedDevice('token');
    const { controller, store, keyValue } = shared;
    await controller.start();
    await controller.logIn('alice', 'secret');
    const { replica } = ready(controller);
    const wiping = vi.spyOn(store, 'wipe').mockRejectedValueOnce(new Error('disk-gone'));

    await expect(controller.logOut()).rejects.toThrow('disk-gone');

    expect(ready(controller).replica).toBe(replica);
    await expect(replica.createList('House')).rejects.toThrow('replica-closed');
    await expect(controller.setAccountSetting('theme', 'dark')).rejects.toThrow('replica-closed');

    expect(await controller.logOut()).toEqual({ kind: 'done' });
    expect(wiping).toHaveBeenCalledTimes(2);
    expect(controller.state()).toEqual({ kind: 'logged-out' });
    expect(await store.load()).toBeNull();
    expect(await keyValue.get('me')).toBeNull();
  });

  describe("a logout that couldn't finish", () => {
    const NOTE = 'device:logoutOwed';
    const SIGN_OUT = '/api/auth/sign-out';
    const SIGN_IN = '/api/auth/sign-in/username';
    const NEW_BOB = { username: 'bob', email: 'bob@example.com', password: 'secret-secret', givenName: 'Bob', familyName: '', acceptTerms: true };

    async function loggedIn(auth: Platform['auth']) {
      const shared = sharedDevice(auth);
      await shared.controller.start();
      await shared.controller.logIn('alice', 'secret');
      shared.device.requests.length = 0;
      return shared;
    }

    /** Alice has logged out while the server couldn't be reached. */
    async function loggedOutOffline(auth: Platform['auth']) {
      const shared = await loggedIn(auth);
      shared.device.signOutAnswer = 'unreachable';
      expect(await shared.controller.logOut()).toEqual({ kind: 'done' });
      shared.device.requests.length = 0;
      return shared;
    }

    /** Alice's session has ended, and deleting her data after "Discard and log out" failed. */
    async function failedDiscard(auth: Platform['auth']) {
      const shared = await loggedIn(auth);
      const { controller, device, store } = shared;
      device.expired = true;
      await ready(controller).replica.sync();
      await ready(controller).replica.createList('Discarded');
      const wiping = vi.spyOn(store, 'wipe').mockRejectedValueOnce(new Error('disk-gone'));
      await expect(controller.logOut('discard')).rejects.toThrow('disk-gone');
      device.requests.length = 0;
      return { ...shared, wiping };
    }

    /** Alice, whose session has ended, is logging in again: the server has yet to answer. */
    async function loggingInAgain(auth: Platform['auth']) {
      const shared = await loggedIn(auth);
      const { controller, device } = shared;
      device.expired = true;
      await ready(controller).replica.sync();
      const answer = gate();
      device.signInWaits = answer.opened;
      const again = controller.logInAgain('alice', 'secret');
      await vi.waitFor(() => { expect(device.requests).toContain(SIGN_IN); });
      return { ...shared, answer, again };
    }

    /** Logging in again after a failed "Discard and log out" is deleting the old data, before it opens a fresh replica. */
    async function deletingBeforeFreshReplica(shared: Awaited<ReturnType<typeof failedDiscard>>) {
      const reached = gate();
      const deleting = gate();
      const wipe = MemoryStore.prototype.wipe.bind(shared.store);
      shared.wiping.mockImplementationOnce(wipe).mockImplementationOnce(async () => {
        reached.open();
        await deleting.opened;
        await wipe();
      });
      const again = shared.controller.logInAgain('alice', 'secret');
      await reached.opened;
      return { again, deleting };
    }

    const expectReadyAfterRestart = async ({ restart }: ReturnType<typeof sharedDevice>, user: Me): Promise<void> => {
      const next = restart();
      await next.start();
      expect(ready(next)).toMatchObject({ me: user, sessionEnded: false });
    };

    test('an offline logout is finished on the next start', async () => {
      const { device, keyValue, restart } = await loggedOutOffline('cookie');
      expect(await keyValue.get(NOTE)).toBe(true);

      device.signOutAnswer = 'ok';
      const answer = gate();
      device.signOutWaits = answer.opened;
      const next = restart();
      await next.start();
      // The login page doesn't wait for the answer.
      expect(next.state()).toEqual({ kind: 'logged-out' });
      await vi.waitFor(() => { expect(device.requests).toEqual([SIGN_OUT]); });
      expect(await keyValue.get(NOTE)).toBe(true);

      answer.open();
      await vi.waitFor(async () => { expect(await keyValue.get(NOTE)).toBeNull(); });
      expect(next.state()).toEqual({ kind: 'logged-out' });
      expect(device.requests).toEqual([SIGN_OUT]);
    });

    test('still offline, the next start shows the login page', async () => {
      const { device, errors, keyValue, restart } = await loggedOutOffline('cookie');
      const next = restart();
      await next.start();
      await settle();
      expect(next.state()).toEqual({ kind: 'logged-out' });
      expect(device.requests).toEqual([SIGN_OUT]);
      expect(await keyValue.get(NOTE)).toBe(true);
      expect(errors).toEqual([]);
    });

    test.each(['cookie', 'token'] as const)('a failed deletion is finished on the next start (%s)', async (auth) => {
      const { keyValue, restart, store } = await failedDiscard(auth);
      expect(await store.load()).not.toBeNull();
      const next = restart();
      const states: string[] = [];
      next.onChange(() => states.push(next.state().kind));
      await next.start();
      expect(states).toEqual(['logged-out']);
      expect(await store.load()).toBeNull();
      await vi.waitFor(async () => { expect(await keyValue.get(NOTE)).toBeNull(); });
    });

    test('a deletion that fails again at the start makes it reject, without opening the replica', async () => {
      const { keyValue, restart, wiping } = await failedDiscard('cookie');
      wiping.mockRejectedValueOnce(new Error('disk-still-gone'));
      const next = restart();
      await expect(next.start()).rejects.toThrow('disk-still-gone');
      expect(next.state()).toEqual({ kind: 'starting' });
      expect(await keyValue.get(NOTE)).toBe(true);
    });

    test('logging in finishes an owed logout first', async () => {
      const { controller, device, keyValue } = await loggedOutOffline('cookie');
      await expect(controller.logIn('bob', 'secret')).rejects.toBeInstanceOf(NetworkError);
      expect(device.requests).toEqual([SIGN_OUT]);
      expect(await keyValue.get(NOTE)).toBe(true);

      device.signOutAnswer = 'ok';
      device.requests.length = 0;
      await controller.logIn('bob', 'secret');
      expect(device.requests.slice(0, 2)).toEqual([SIGN_OUT, SIGN_IN]);
    });

    test("a login made while the start's sign-out is unanswered waits for it", async () => {
      const shared = await loggedOutOffline('cookie');
      const { device, restart } = shared;
      device.signOutAnswer = 'ok';
      const answer = gate();
      device.signOutWaits = answer.opened;
      const next = restart();
      await next.start();
      const loggingIn = next.logIn('bob', 'secret');
      await settle();
      expect(device.requests).toEqual([SIGN_OUT]);

      answer.open();
      await loggingIn;
      expect(device.requests.filter((path) => path === SIGN_OUT)).toHaveLength(1);
      expect(ready(next)).toMatchObject({ me: users.bob, sessionEnded: false });
      await expectReadyAfterRestart(shared, users.bob);
    });

    describe('a new login leaves no logout owed', () => {
      test.each([
        ['logIn', SIGN_IN, (c: AppController) => c.logIn('bob', 'secret')],
        ['signUp', '/api/auth/sign-up/email', (c: AppController) => c.signUp(NEW_BOB)],
      ] as const)('%s', async (_, path, enter) => {
        const shared = await loggedOutOffline('cookie');
        const { controller, device, keyValue } = shared;
        device.signOutAnswer = 'ok';
        const answer = gate();
        device.signInWaits = answer.opened;
        const entering = enter(controller);
        await vi.waitFor(() => { expect(device.requests).toContain(path); });
        expect(await keyValue.get(NOTE)).toBeNull();
        answer.open();
        await entering;
        await expectReadyAfterRestart(shared, users.bob);
      });

      test.each(['cookie', 'token'] as const)('logInAgain (%s)', async (auth) => {
        const shared = await failedDiscard(auth);
        const { accepted, controller, device, keyValue } = shared;
        expect(await keyValue.get(NOTE)).toBe(true);
        const answer = gate();
        device.signInWaits = answer.opened;
        const again = controller.logInAgain('alice', 'secret');
        await vi.waitFor(() => { expect(device.requests).toContain(SIGN_IN); });
        expect(await keyValue.get(NOTE)).toBeNull();
        answer.open();
        await again;
        expect(await keyValue.get(NOTE)).toBeNull();
        await expectReadyAfterRestart(shared, users.alice);
        expect(accepted.map(({ op }) => op.content?.value)).not.toContain('Discarded');
      });
    });

    test('a logout that fails while logging in again is not owed by the new session', async () => {
      const shared = await loggingInAgain('token');
      const { again, answer, controller, keyValue, store } = shared;
      vi.spyOn(store, 'wipe').mockRejectedValueOnce(new Error('disk-gone'));
      await expect(controller.logOut('discard')).rejects.toThrow('disk-gone');
      expect(await keyValue.get(NOTE)).toBe(true);
      answer.open();
      await again;
      expect(await keyValue.get(NOTE)).toBeNull();
      await expectReadyAfterRestart(shared, users.alice);
    });

    test("if that logout's note can't be deleted, the new session is ended and the login fails", async () => {
      const { again, answer, controller, device, keyValue, store } = await loggingInAgain('token');
      vi.spyOn(store, 'wipe').mockRejectedValueOnce(new Error('disk-gone'));
      await expect(controller.logOut('discard')).rejects.toThrow('disk-gone');
      vi.spyOn(keyValue, 'delete').mockRejectedValueOnce(new Error('note-stuck'));
      const signOuts = device.signOuts;
      answer.open();
      await expect(again).rejects.toThrow('note-stuck');
      expect(device.signOuts).toBe(signOuts + 1);
      expect(ready(controller).sessionEnded).toBe(true);
      expect(await keyValue.get(NOTE)).toBe(true);
      expect(await store.load()).toBeNull();
    });

    test('logging out while logging in again opens a fresh replica', async () => {
      const shared = await failedDiscard('cookie');
      const { controller, device, keyValue, restart, store } = shared;
      const { again, deleting } = await deletingBeforeFreshReplica(shared);
      device.signOutAnswer = 'unreachable';
      const out = controller.logOut('discard');
      await settle();
      // It has yet to write its note: the login would delete it.
      expect(await keyValue.get(NOTE)).toBeNull();
      deleting.open();
      await again;
      expect(await out).toEqual({ kind: 'done' });
      expect(controller.state()).toEqual({ kind: 'logged-out' });
      expect(await store.load()).toBeNull();
      expect(await keyValue.get('me')).toBeNull();
      // The new session's cookie is still there, so its sign-out is owed.
      expect(await keyValue.get(NOTE)).toBe(true);
      const next = restart();
      await next.start();
      expect(next.state()).toEqual({ kind: 'logged-out' });
    });

    test('logging out while the fresh replica is being opened logs out of that one', async () => {
      const shared = await failedDiscard('token');
      const { controller, store } = shared;
      const { undo } = ready(controller);
      const { again, deleting } = await deletingBeforeFreshReplica(shared);
      // The old replica's undo answers only once the fresh one is open.
      vi.spyOn(undo, 'apply').mockImplementation(() => again);
      const out = controller.logOut('discard');
      deleting.open();
      await Promise.all([again, out]);
      expect(controller.state()).toEqual({ kind: 'logged-out' });
      expect(await store.load()).toBeNull();
    });

    test('a logout asked for before the fresh replica was being opened waits for it', async () => {
      const shared = await failedDiscard('cookie');
      const { controller, device, keyValue, store } = shared;
      const applied = gate();
      vi.spyOn(ready(controller).undo, 'apply').mockImplementation(() => applied.opened);
      const out = controller.logOut('discard');
      const { again, deleting } = await deletingBeforeFreshReplica(shared);
      device.signOutAnswer = 'unreachable';
      applied.open();
      await settle();
      expect(await keyValue.get(NOTE)).toBeNull();
      deleting.open();
      await Promise.all([again, out]);
      expect(controller.state()).toEqual({ kind: 'logged-out' });
      expect(await store.load()).toBeNull();
      expect(await keyValue.get(NOTE)).toBe(true);
    });

    test('a logout made while logging in again is finishing an owed one keeps its own note', async () => {
      const { controller, device, keyValue } = await failedDiscard('cookie');
      const answer = gate();
      device.signOutWaits = answer.opened;
      const again = controller.logInAgain('alice', 'secret');
      await vi.waitFor(() => { expect(device.requests).toEqual([SIGN_OUT]); });
      const out = controller.logOut('discard');
      await settle();
      device.signOutAnswer = 'unreachable';
      answer.open();
      await Promise.all([again, out]);
      expect(controller.state()).toEqual({ kind: 'logged-out' });
      expect(await keyValue.get(NOTE)).toBe(true);
      expect(device.requests).not.toContain(SIGN_IN);
    });

    describe('logging out while the server has yet to answer a login made again', () => {
      /** Alice logged out, and the server ended her old session, before it answered the login. */
      async function loggedOutMeanwhile(auth: Platform['auth'] = 'cookie') {
        const shared = await loggingInAgain(auth);
        expect(await shared.controller.logOut('discard')).toEqual({ kind: 'done' });
        expect(shared.controller.state()).toEqual({ kind: 'logged-out' });
        return shared;
      }

      const expectLoggedOutAfterRestart = async ({ restart }: ReturnType<typeof sharedDevice>): Promise<void> => {
        const next = restart();
        await next.start();
        await settle();
        expect(next.state()).toEqual({ kind: 'logged-out' });
      };

      test('the sign-out stays owed until the login is answered, in case the app closes first', async () => {
        const { device, keyValue } = await loggedOutMeanwhile();
        expect(await keyValue.get(NOTE)).toBe(true);
        // Nobody wants the answer any more.
        expect(device.signInSignal?.aborted).toBe(true);
      });

      test("the late login's session is ended, and nothing stays owed", async () => {
        const shared = await loggedOutMeanwhile();
        shared.answer.open();
        await shared.again;
        expect(await shared.keyValue.get(NOTE)).toBeNull();
        await expectLoggedOutAfterRestart(shared);
      });

      test("if the late login's session can't be ended, that is owed", async () => {
        const shared = await loggedOutMeanwhile();
        shared.device.signOutAnswer = 'unreachable';
        shared.answer.open();
        await shared.again;
        expect(shared.controller.state()).toEqual({ kind: 'logged-out' });
        expect(await shared.keyValue.get(NOTE)).toBe(true);
        shared.device.signOutAnswer = 'ok';
        await expectLoggedOutAfterRestart(shared);
        expect(await shared.keyValue.get(NOTE)).toBeNull();
        expect(shared.errors).toEqual([]);
      });

      test("if the note that it's owed can't be written, its session is ended all the same", async () => {
        const shared = await loggingInAgain('cookie');
        const { again, answer, controller, device, errors, keyValue } = shared;
        device.expired = false;
        device.revoke('alice');
        await ready(controller).replica.sync();
        await vi.waitFor(() => { expect(controller.state()).toEqual({ kind: 'logged-out' }); });
        vi.spyOn(keyValue, 'set').mockRejectedValueOnce(new Error('disk-full'));
        answer.open();
        await again;
        expect(errors).toEqual([new Error('disk-full')]);
        expect(device.signOuts).toBe(1);
        await expectLoggedOutAfterRestart(shared);
      });

      test("the same when the server doesn't say whose session it is", async () => {
        const shared = await loggedOutMeanwhile();
        shared.device.signOutAnswer = 'unreachable';
        shared.device.meAnswer = 'unreachable';
        shared.answer.open();
        await expect(shared.again).rejects.toBeInstanceOf(NetworkError);
        expect(await shared.keyValue.get(NOTE)).toBe(true);
        shared.device.signOutAnswer = 'ok';
        shared.device.meAnswer = 'ok';
        await expectLoggedOutAfterRestart(shared);
      });

      test('a login that fails leaves nothing owed', async () => {
        const shared = await loggedOutMeanwhile();
        shared.device.signInAnswer = 'unreachable';
        shared.answer.open();
        await expect(shared.again).rejects.toBeInstanceOf(NetworkError);
        expect(await shared.keyValue.get(NOTE)).toBeNull();
      });

      test('a session revoked meanwhile leaves no login behind either', async () => {
        const shared = await loggingInAgain('cookie');
        const { again, answer, controller, device, keyValue } = shared;
        device.expired = false;
        device.revoke('alice');
        await ready(controller).replica.sync();
        await vi.waitFor(() => { expect(controller.state()).toEqual({ kind: 'logged-out' }); });
        device.signOutAnswer = 'unreachable';
        answer.open();
        await again;
        expect(await keyValue.get(NOTE)).toBe(true);
      });

      test.each(['cookie', 'token'] as const)("another user's login waits for it, and keeps its own session (%s)", async (auth) => {
        const shared = await loggedOutMeanwhile(auth);
        const { again, answer, controller, device } = shared;
        device.requests.length = 0;
        const bob = controller.logIn('bob', 'secret');
        await settle();
        expect(device.requests).toEqual([]);
        answer.open();
        await Promise.all([again, bob]);
        await settle();
        await expectBobsAlone(shared);
        await expectReadyAfterRestart(shared, users.bob);
      });

      test('logging in again twice at once is one after the other', async () => {
        const { again, answer, controller, device } = await loggingInAgain('cookie');
        const second = controller.logInAgain('alice', 'secret').catch((error: unknown) => error);
        await settle();
        expect(device.requests.filter((path) => path === SIGN_IN)).toHaveLength(1);
        answer.open();
        await again;
        expect(await second).toMatchObject({ message: 'session-not-ended' });
        expect(ready(controller).sessionEnded).toBe(false);
      });
    });

    test("a login waits for a logout still under way, which would delete the new user's data", async () => {
      const shared = await loggedIn('cookie');
      const { controller, device } = shared;
      device.revoke('alice');
      const answer = gate();
      device.signOutWaits = answer.opened;
      // The sync before logging out finds the session revoked, and that ends in logged-out first.
      await ready(controller).replica.createList('House');
      const out = controller.logOut();
      await vi.waitFor(() => {
        expect(device.requests).toContain(SIGN_OUT);
        expect(controller.state()).toEqual({ kind: 'logged-out' });
      });
      // Only the first sign-out is slow.
      device.signOutWaits = null;
      const bob = controller.logIn('bob', 'secret');
      await settle();
      expect(device.requests).not.toContain(SIGN_IN);
      answer.open();
      await Promise.all([out, bob]);
      await settle();
      expect(ready(controller).me).toEqual(users.bob);
      expect((await shared.store.load())?.userId).toBe(users.bob.userId);
      await expectReadyAfterRestart(shared, users.bob);
    });

    test('a storage error while finishing it after the start is reported, a failed sign-out is not', async () => {
      const { device, errors, keyValue, restart } = await loggedOutOffline('cookie');
      device.signOutAnswer = 500;
      await restart().start();
      await settle();
      expect(errors).toEqual([]);
      device.signOutAnswer = 'ok';
      vi.spyOn(keyValue, 'delete').mockRejectedValueOnce(new Error('disk-gone'));
      await restart().start();
      await vi.waitFor(() => { expect(errors).toEqual([new Error('disk-gone')]); });
    });

    test('on a token platform only the deletion can be owed', async () => {
      const { controller, keyValue, store } = await loggedOutOffline('token');
      expect(controller.state()).toEqual({ kind: 'logged-out' });
      expect(await store.load()).toBeNull();
      expect(await keyValue.get(NOTE)).toBeNull();
    });

    test('a 401 to the sign-out counts as ended', async () => {
      const { controller, device, keyValue } = await loggedIn('cookie');
      device.signOutAnswer = 401;
      await controller.logOut();
      expect(await keyValue.get(NOTE)).toBeNull();
    });

    test("a 500 to the sign-out doesn't count as ended", async () => {
      const { controller, device, keyValue } = await loggedIn('cookie');
      device.signOutAnswer = 500;
      await controller.logOut();
      expect(controller.state()).toEqual({ kind: 'logged-out' });
      expect(await keyValue.get(NOTE)).toBe(true);
    });

    test("a note that can't be written is reported, and logging out goes on", async () => {
      const { controller, errors, keyValue, store } = await loggedIn('cookie');
      vi.spyOn(keyValue, 'set').mockRejectedValueOnce(new Error('disk-full'));
      expect(await controller.logOut()).toEqual({ kind: 'done' });
      expect(errors).toEqual([new Error('disk-full')]);
      expect(controller.state()).toEqual({ kind: 'logged-out' });
      expect(await store.load()).toBeNull();
    });

    test('another user logging in after an unfinished logout', async () => {
      const shared = await failedDiscard('cookie');
      const next = shared.restart();
      await next.start();
      await next.logIn('bob', 'secret');
      await expectBobsAlone({ ...shared, controller: next });
      expect(ready(next).replica.state().lists.size).toBe(0);
    });
  });
});

describe('AppController undo', () => {
  const GRANT_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
  const REMOVED = { key: 'notices.collaboratorRemoved' };

  test("notices last the effective notice duration", async () => {
    vi.useFakeTimers();
    try {
      const platform = await storedPlatform(meOf('alice'));
      const server = new FakeFetch();
      server.online = false;
      const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
      await controller.start();
      await controller.setDeviceOverride('noticeDuration', 'fast');
      const { replica, undo } = ready(controller);
      await undo.edit(REMOVED, (options) => replica.createList('House', options));
      await vi.advanceTimersByTimeAsync(1499);
      expect(undo.held()).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(undo.held()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test('logOut() applies a held change before counting unsynced ones', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const { replica, undo } = ready(controller);
    await undo.edit(REMOVED, (options) => replica.createList('House', options));
    expect(replica.pending()).toEqual([]);

    expect(await controller.logOut()).toEqual({ kind: 'unsynced', count: 2, sessionEnded: false });
    expect(undo.held()).toBeNull();
    expect(await pendingCount(platform)).toBe(2);
  });

  test('a request left held from the last run is made once the app goes live', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.mode = 'ok';
    await platform.keyValue.set('undo.request', [{ kind: 'removeGrants', grantIds: [GRANT_ID] }]);
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice }).on(`DELETE /api/grants/${GRANT_ID}`, { status: 204 });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toHaveLength(1);
    expect(await platform.keyValue.get('undo.request')).toBeNull();
  });

  test('a request held when the session expires is made after logging in again', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-expired' } }).on(`DELETE /api/grants/${GRANT_ID}`, { status: 204 });
    const errors: unknown[] = [];
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch, onError: (e) => errors.push(e) });
    await controller.start();
    expect(ready(controller).sessionEnded).toBe(true);

    // Held, and its notice goes, under the ended session: nothing is sent, and it's kept.
    const { undo } = ready(controller);
    await undo.request({ kind: 'removeGrants', grantIds: [GRANT_ID] }, REMOVED);
    await undo.apply();
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toEqual([]);
    expect(await platform.keyValue.get('undo.request')).not.toBeNull();

    server
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } })
      .on('GET /api/me', { status: 200, body: alice });
    platform.mode = 'ok';
    await controller.logInAgain('alice', 'secret');
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toHaveLength(1);
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)[0]?.init.headers).toMatchObject({ authorization: 'Bearer new-token' });
    expect(await platform.keyValue.get('undo.request')).toBeNull();
    expect(errors).toEqual([]);
  });

  test('a revoked session drops a held request with the rest of the data', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const { replica, undo } = ready(controller);
    await undo.request({ kind: 'removeGrants', grantIds: [GRANT_ID] }, REMOVED);

    platform.mode = 'session-revoked';
    await replica.sync();
    await vi.waitFor(() => {
      expect(controller.state()).toEqual({ kind: 'logged-out' });
    });
    expect(undo.held()).toBeNull();
    expect(await platform.keyValue.get('undo.request')).toBeNull();
    await undo.apply();
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toEqual([]);
  });
});

/** Seeds a confirmed grant from `me` to `userId`, so the replica's state names that user (and holds data). */
async function grantTo(platform: TestPlatform, me: Me, userId: string): Promise<void> {
  await platform.store.appendConfirmed(
    [
      {
        id: newId(),
        action: newId(),
        hlc: '000000000000001:000000:node',
        record: { type: 'grant', id: newId() },
        meta: { kind: 'grant', userId, target: { kind: 'list', id: newId() }, role: 'editor' },
        content: null,
        seq: 1,
        authorId: me.userId,
      },
    ],
    1,
  );
}

const personOf = (username: string) => ({ id: newId(), username, givenName: username, familyName: 'Example' });

/** What `promise` did within a moment: it resolved, or was still pending. */
const settling = (promise: Promise<void>): Promise<'resolved' | 'pending'> =>
  Promise.race([
    promise.then(() => 'resolved' as const),
    new Promise<'pending'>((resolve) =>
      setTimeout(() => {
        resolve('pending');
      }, 30),
    ),
  ]);

describe('AppController settings', () => {
  test('a device override wins over the account value, and clearing it falls back', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    let changes = 0;
    controller.onChange(() => (changes += 1));

    expect(await controller.setAccountSetting('theme', 'light')).toEqual({ ok: true, value: undefined });
    expect(controller.accountSetting('theme')).toBe('light');
    expect(controller.settings().theme).toBe('light');
    expect(controller.deviceOverride('theme')).toBeUndefined();

    const before = changes;
    expect(await controller.setDeviceOverride('theme', 'dark')).toEqual({ ok: true, value: undefined });
    expect(changes).toBeGreaterThan(before);
    expect(controller.settings().theme).toBe('dark');
    expect(controller.deviceOverride('theme')).toBe('dark');
    expect(controller.accountSetting('theme')).toBe('light');

    const beforeClear = changes;
    await controller.clearDeviceOverride('theme');
    expect(changes).toBeGreaterThan(beforeClear);
    expect(controller.settings().theme).toBe('light');
    expect(controller.deviceOverride('theme')).toBeUndefined();
  });

  test('a change made outside Settings goes where the effective value comes from', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    // No override: the account changes.
    expect(await controller.changeSetting('theme', 'light')).toEqual({ ok: true, value: undefined });
    expect(controller.accountSetting('theme')).toBe('light');
    expect(controller.deviceOverride('theme')).toBeUndefined();

    // An override: it changes, and the account keeps its value.
    await controller.setDeviceOverride('theme', 'dark');
    expect(await controller.changeSetting('theme', 'device')).toEqual({ ok: true, value: undefined });
    expect(controller.deviceOverride('theme')).toBe('device');
    expect(controller.accountSetting('theme')).toBe('light');
    expect(controller.settings().theme).toBe('device');

    // Refused values are reported either way.
    expect(await controller.changeSetting('theme', 'neon')).toMatchObject({ ok: false });
    expect(controller.deviceOverride('theme')).toBe('device');
  });

  test('an invalid override or account setting is refused with field errors', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    expect(await controller.setDeviceOverride('theme', 'neon')).toEqual({ ok: false, errors: [{ field: 'theme', code: 'invalid' }] });
    expect(await controller.setAccountSetting('theme', 'neon')).toMatchObject({ ok: false });
    expect(controller.deviceOverride('theme')).toBeUndefined();
    expect(ready(controller).replica.pending()).toEqual([]);
  });

  test('overrides survive reopening the controller on the same key-value store', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const first = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await first.start();
    await first.setDeviceOverride('theme', 'dark');
    first.close();

    const second = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await second.start();
    expect(second.deviceOverride('theme')).toBe('dark');
    expect(second.settings().theme).toBe('dark');
  });

  test('without a session, settings are the defaults and changes are refused', async () => {
    const controller = new AppController({ baseUrl: BASE_URL, platform: new TestPlatform(), fetch: new FakeFetch().fetch });
    expect(controller.settings().theme).toBeDefined();
    await expect(controller.setDeviceOverride('theme', 'dark')).rejects.toThrow('not-ready');
    await expect(controller.setAccountSetting('theme', 'dark')).rejects.toThrow('not-ready');
  });

  test("after logging out and in as another user, the first user's overrides and names are gone", async () => {
    const alice = meOf('alice');
    const bob = meOf('bob');
    const carol = personOf('carol');
    const platform = await storedPlatform(alice);
    await grantTo(platform, alice, carol.id);
    const server = new FakeFetch()
      .on('POST /api/people', { status: 200, body: { people: [carol] } })
      .on('POST /api/auth/sign-out', { status: 200, body: { success: true } })
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'bob-token' } })
      .on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    await controller.setDeviceOverride('theme', 'dark');
    await vi.waitFor(() => {
      expect(controller.person(carol.id)).toEqual(carol);
    });

    expect(await controller.logOut('discard')).toEqual({ kind: 'done' });
    // While logged out, before anyone logs in again.
    expect(controller.deviceOverride('theme')).toBeUndefined();
    expect(controller.person(carol.id)).toBeNull();
    server.on('GET /api/me', { status: 200, body: bob });
    await controller.logIn('bob', 'secret');

    expect(ready(controller).me).toEqual(bob);
    expect(controller.deviceOverride('theme')).toBeUndefined();
    expect(controller.settings().theme).not.toBe('dark');
    expect(controller.person(carol.id)).toBeNull();
  });

  // The app may be closed or crash between the steps of deleting the device's data; whichever
  // step fails, the next user never inherits the first user's overrides or names.
  test.each(['replica', 'key-value'] as const)(
    "a logout interrupted when deleting the %s store doesn't hand the next user the first user's overrides and names",
    async (failing) => {
      const alice = meOf('alice');
      const bob = meOf('bob');
      const carol = personOf('carol');
      const platform = await storedPlatform(alice);
      await grantTo(platform, alice, carol.id);
      const server = new FakeFetch()
        .on('POST /api/people', { status: 200, body: { people: [carol] } })
        .on('POST /api/auth/sign-out', { status: 200, body: { success: true } })
        .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'bob-token' } })
        .on('GET /api/me', { status: 200, body: alice });
      const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
      await controller.start();
      await controller.setDeviceOverride('theme', 'dark');
      await vi.waitFor(() => {
        expect(controller.person(carol.id)).toEqual(carol);
      });

      // Logging out stops at the failing step, as if the app crashed there.
      const crash = new Error('crash');
      if (failing === 'replica') vi.spyOn(platform.store, 'wipe').mockRejectedValueOnce(crash);
      else vi.spyOn(platform.keyValue, 'clear').mockRejectedValueOnce(crash);
      await expect(controller.logOut('discard')).rejects.toThrow('crash');
      controller.close();

      // The app starts again. Alice's session ended on the server, so whatever was stored opens as
      // her (and she can log out again) or the app is logged out.
      server.on('GET /api/me', { status: 401, body: { code: 'session-expired' } });
      const restarted = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
      await restarted.start();
      if (restarted.state().kind === 'ready') {
        expect(ready(restarted).me).toEqual(alice);
        expect(await restarted.logOut('discard')).toEqual({ kind: 'done' });
      }
      expect(restarted.state()).toEqual({ kind: 'logged-out' });

      server.on('GET /api/me', { status: 200, body: bob });
      await restarted.logIn('bob', 'secret');
      expect(ready(restarted).me).toEqual(bob);
      expect(restarted.deviceOverride('theme')).toBeUndefined();
      expect(restarted.person(carol.id)).toBeNull();
    },
  );
});

describe('AppController device', () => {
  const FIREFOX: DeviceInfo = { kind: 'browser', browser: 'Firefox', os: 'Linux' };
  const CHROME: DeviceInfo = { kind: 'browser', browser: 'Chrome', os: 'Linux' };
  const NOTICE = { key: 'notices.created' };

  /** The descriptions of devices sent to the server, in order. */
  const sent = (platform: TestPlatform) => platform.pushed.flatMap((op) => (op.content?.field.startsWith('device.') === true ? [op.content] : []));
  /** Long enough for a write that shouldn't happen to happen. */
  const moment = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

  async function started(options: { device?: DeviceInfo | null; mode?: Mode } = {}) {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.device = options.device === undefined ? FIREFOX : options.device;
    platform.mode = options.mode ?? 'ok';
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const errors: unknown[] = [];
    const open = async (): Promise<AppController> => {
      const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch, onError: (error) => errors.push(error) });
      await controller.start();
      return controller;
    };
    return { platform, server, errors, open, controller: await open() };
  }

  test('is recorded once the first sync worked, under the ID its operations carry', async () => {
    const { platform, controller } = await started();
    await vi.waitFor(() => {
      expect(sent(platform)).toHaveLength(1);
    });
    const { replica } = ready(controller);
    await replica.createList('House');
    const deviceId = deviceOf(platform.pushed.at(-1)?.hlc ?? '');
    expect(sent(platform)).toMatchObject([{ field: deviceField(deviceId), value: FIREFOX }]);
    expect(deviceInfos(replica.state().settings)).toEqual(new Map([[deviceId, FIREFOX]]));
  });

  test('waits for the first sync to end', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.device = FIREFOX;
    platform.mode = 'ok';
    let answer!: () => void;
    platform.pullGate = new Promise((resolve) => (answer = resolve));
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    const starting = controller.start();
    await vi.waitFor(() => {
      expect(controller.state().kind).toBe('ready');
    });
    // An edit meanwhile changes the replica, whose status is still the 'ok' it opened with.
    await ready(controller).replica.createList('House');
    await moment();
    expect(ready(controller).replica.state().settings.size).toBe(0);

    answer();
    await starting;
    await vi.waitFor(() => {
      expect(sent(platform)).toHaveLength(1);
    });
  });

  test('is not written again when unchanged, whatever order its keys are stored in', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.device = FIREFOX;
    platform.mode = 'ok';
    const deviceId = (await platform.store.load())?.deviceId ?? '';
    // As the server's database gives it back: shorter keys first.
    const value = { os: 'Linux', kind: 'browser', browser: 'Firefox' };
    await platform.store.appendConfirmed(
      [
        {
          id: newId(),
          action: newId(),
          hlc: `000000000000001:000000:${deviceId}`,
          record: { type: 'settings', id: alice.userId },
          meta: null,
          content: { field: deviceField(deviceId), value, replaces: null },
          seq: 1,
          authorId: alice.userId,
        },
      ],
      1,
    );
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    await moment();
    expect(ready(controller).replica.state().settings.get(deviceField(deviceId))).toEqual(value);
    expect(platform.pushed).toEqual([]);
    expect(ready(controller).replica.pending()).toEqual([]);
  });

  test('is written again when the browser or system changed', async () => {
    const { platform, controller, open } = await started();
    await vi.waitFor(() => {
      expect(sent(platform)).toHaveLength(1);
    });
    controller.close();

    platform.device = CHROME;
    await open();
    await vi.waitFor(() => {
      expect(sent(platform).map((c) => c.value)).toEqual([FIREFOX, CHROME]);
    });
    expect(new Set(sent(platform).map((c) => c.field)).size).toBe(1);
  });

  test('is not recorded while offline, and is once a sync works', async () => {
    const { platform, controller } = await started({ mode: 'offline' });
    const { replica } = ready(controller);
    await replica.createList('House');
    await moment();
    expect(replica.pending()).toHaveLength(2);

    platform.mode = 'ok';
    await replica.sync();
    await vi.waitFor(() => {
      expect(sent(platform)).toHaveLength(1);
    });
  });

  test('is not recorded while logged out, and is after logging in again', async () => {
    const { platform, server, controller } = await started({ mode: 'session-expired' });
    expect(ready(controller).sessionEnded).toBe(true);
    await ready(controller).replica.createList('House');
    await moment();
    expect(ready(controller).replica.pending()).toHaveLength(2);

    server.on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'new-token' } });
    platform.mode = 'ok';
    let answer!: () => void;
    platform.pullGate = new Promise((resolve) => (answer = resolve));
    const loggingIn = controller.logInAgain('alice', 'secret');
    await vi.waitFor(() => {
      expect(ready(controller).sessionEnded).toBe(false);
    });
    await moment();
    expect(ready(controller).replica.state().settings.size).toBe(0);

    answer();
    await loggingIn;
    await vi.waitFor(() => {
      expect(sent(platform)).toHaveLength(1);
    });
  });

  test('waits until no action is held, so its Undo still works', async () => {
    const { platform, controller } = await started({ mode: 'offline' });
    const { replica, undo } = ready(controller);
    await undo.edit(NOTICE, (options) => replica.createList('House', options));
    platform.mode = 'ok';
    await replica.sync();
    await moment();
    expect(undo.held()).not.toBeNull();
    expect(platform.pushed).toEqual([]);

    await undo.undo();
    await vi.waitFor(() => {
      expect(sent(platform)).toHaveLength(1);
    });
    expect(platform.pushed).toHaveLength(1);
    expect(replica.state().lists.size).toBe(0);
  });

  test("waits for an action whose edit is still being stored, so it isn't applied early", async () => {
    const { platform, controller } = await started({ mode: 'offline' });
    const { replica, undo } = ready(controller);
    let store!: () => void;
    const stored = new Promise<void>((resolve) => (store = resolve));
    const putHeld = platform.store.putHeld.bind(platform.store);
    platform.store.putHeld = async (action, ops) => {
      await stored;
      await putHeld(action, ops);
    };
    const editing = undo.edit(NOTICE, (options) => replica.createList('House', options));
    platform.mode = 'ok';
    await replica.sync();
    store();
    await editing;
    await moment();
    expect(undo.held()).not.toBeNull();
    expect(platform.pushed).toEqual([]);

    await undo.apply();
    await vi.waitFor(() => {
      expect(sent(platform)).toHaveLength(1);
    });
  });

  test('an unknown device records nothing', async () => {
    const { platform, controller } = await started({ device: null });
    await moment();
    expect(platform.pushed).toEqual([]);
    expect(ready(controller).replica.state().settings.size).toBe(0);
  });

  test("a server that refuses it, as an older one does, is tried once per start and never listed as couldn't sync", async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.device = FIREFOX;
    platform.mode = 'ok';
    platform.refuses = (op) => op.content?.field.startsWith('device.') === true || op.content?.value === 'Refused';
    const deviceId = (await platform.store.load())?.deviceId ?? '';
    // Left by an earlier version of the app, beside a change of the user's.
    const refused = (field: string, value: string | { kind: string }, type: 'settings' | 'task'): RejectedOp => ({
      op: { id: newId(), action: newId(), hlc: `000000000000001:000000:${deviceId}`, record: { type, id: alice.userId }, meta: null, content: { field, value, replaces: null } },
      code: 'invalid',
      at: '2026-12-27T00:00:00.000Z',
    });
    const theirs = refused('title', 'Paint fence', 'task');
    await platform.store.putRejected(refused(deviceField(deviceId), { kind: 'android' }, 'settings'));
    await platform.store.putRejected(theirs);

    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const listed = new Set<string>();
    for (const start of [1, 2]) {
      const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
      controller.onChange(() => {
        const state = controller.state();
        if (state.kind === 'ready') for (const { op } of state.replica.rejected()) listed.add(op.content?.field ?? '');
      });
      await controller.start();
      await vi.waitFor(() => {
        expect(sent(platform)).toHaveLength(start);
      });
      const { replica } = ready(controller);
      await replica.createList(start === 1 ? 'Refused' : 'House');
      await vi.waitFor(() => {
        expect(replica.pending()).toEqual([]);
      });
      await replica.sync();
      await moment();
      expect(sent(platform)).toHaveLength(start);
      expect(replica.rejected().map((r) => r.op.content?.value)).toEqual(['Paint fence', 'Refused']);
      controller.close();
    }
    expect([...listed]).toEqual(['title']);
    expect((await platform.store.load())?.rejected.map((r) => r.op.content?.value)).toEqual(['Paint fence', 'Refused']);
  });

  test("isn't counted as unsynced when logging out, as the user didn't make it", async () => {
    const { platform, server, controller } = await started({ mode: 'offline' });
    server.on('POST /api/auth/sign-out', { status: 200, body: {} });
    const { replica, undo } = ready(controller);
    await undo.edit(NOTICE, (options) => replica.createList('House', options));
    platform.mode = 'ok';
    await replica.sync();
    platform.mode = 'offline';
    await undo.undo();
    await vi.waitFor(() => {
      expect(replica.pending().map((op) => op.content?.value)).toEqual([FIREFOX]);
    });
    await replica.createList('Shed');
    expect(await controller.logOut()).toEqual({ kind: 'unsynced', count: 2, sessionEnded: false });

    platform.mode = 'ok';
    await replica.sync();
    expect(await controller.logOut()).toEqual({ kind: 'done' });
  });

  test("alone, doesn't hold up logging out", async () => {
    const { platform, server, controller } = await started({ mode: 'offline' });
    server.on('POST /api/auth/sign-out', { status: 200, body: {} });
    const { replica, undo } = ready(controller);
    await undo.edit(NOTICE, (options) => replica.createList('House', options));
    platform.mode = 'ok';
    await replica.sync();
    platform.mode = 'offline';
    await undo.undo();
    await vi.waitFor(() => {
      expect(replica.pending()).toHaveLength(1);
    });
    expect(await controller.logOut()).toEqual({ kind: 'done' });
  });

  test('logging out while it waits, then in as another user, writes only the new device', async () => {
    const { platform, server, controller } = await started({ mode: 'offline' });
    const alice = ready(controller);
    const aliceDevice = (await platform.store.load())?.deviceId;
    await alice.undo.edit(NOTICE, (options) => alice.replica.createList('House', options));
    platform.mode = 'ok';
    await alice.replica.sync();
    expect(sent(platform)).toEqual([]);

    server.on('POST /api/auth/sign-out', { status: 200, body: {} });
    expect(await controller.logOut('discard')).toEqual({ kind: 'done' });
    await moment();
    const before = platform.pushed.length;
    const bob = meOf('bob');
    server.on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'bob-token' } }).on('GET /api/me', { status: 200, body: bob });
    await controller.logIn('bob', 'secret');
    await vi.waitFor(() => {
      expect(platform.pushed.length).toBeGreaterThan(before);
    });
    await moment();

    const bobDevice = (await platform.store.load())?.deviceId ?? '';
    expect(bobDevice).not.toBe(aliceDevice);
    expect(platform.pushed.slice(before)).toMatchObject([{ record: { type: 'settings', id: bob.userId }, content: { field: deviceField(bobDevice), value: FIREFOX } }]);
    expect(deviceInfos(ready(controller).replica.state().settings)).toEqual(new Map([[bobDevice, FIREFOX]]));
  });

  test('a write that fails is reported, and tried again at the next start', async () => {
    const { platform, errors, controller, open } = await started({ mode: 'offline' });
    vi.spyOn(platform.store, 'putPending').mockRejectedValueOnce(new Error('disk-full'));
    platform.mode = 'ok';
    await ready(controller).replica.sync();
    await vi.waitFor(() => {
      expect(errors).toMatchObject([{ message: 'disk-full' }]);
    });
    controller.close();

    await open();
    await vi.waitFor(() => {
      expect(sent(platform)).toHaveLength(1);
    });
  });
});

describe('AppController search', () => {
  test('leaving the ready state disposes its search, so a large batch stops indexing', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch().on('POST /api/auth/sign-out', { status: 200, body: { success: true } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const dispose = vi.spyOn(ready(controller).search, 'dispose');
    await controller.logOut('discard');
    expect(controller.state().kind).toBe('logged-out');
    expect(dispose).toHaveBeenCalledTimes(1);
  });


  test("search follows the replica's tasks: created, renamed, then the replica reopened", async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const { replica, search } = ready(controller);
    const listId = await replica.createList('House');
    if (!listId.ok) throw new Error('expected a list');
    const taskId = await replica.createTask(listId.value, 'Buy milk');
    if (!taskId.ok) throw new Error('expected a task');
    expect(search.search('milk', { includeDone: true, limit: 5 }).map((hit) => hit.taskId)).toEqual([taskId.value]);

    await replica.setTaskField(taskId.value, 'title', 'Buy bread');
    expect(search.search('milk', { includeDone: true, limit: 5 })).toEqual([]);
    expect(search.search('bread', { includeDone: true, limit: 5 }).map((hit) => hit.taskId)).toEqual([taskId.value]);
    controller.close();

    const restarted = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await restarted.start();
    expect(ready(restarted).search.search('bread', { includeDone: true, limit: 5 }).map((hit) => hit.taskId)).toEqual([taskId.value]);
    restarted.close();
  });

  test('listeners hear when a large batch has been indexed, so searches made during it are redone', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const { replica } = ready(controller);
    const listId = await replica.createList('House');
    if (!listId.ok) throw new Error('expected a list');
    const fence = await replica.createTask(listId.value, 'Paint fence');
    if (!fence.ok) throw new Error('expected a task');
    for (let i = 0; i < 150; i += 1) await replica.createTask(listId.value, `Task ${String(i)}`);
    controller.close();

    // Reopened, all 151 tasks arrive at once: a large batch, indexed when idle.
    const idle = new ManualIdle();
    const restarted = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch, idle: idle.idle });
    await restarted.start();
    const { search } = ready(restarted);
    const typo = (): string[] => search.search('pant fense', { includeDone: true, limit: 5 }).map((hit) => hit.taskId);
    expect(typo()).toEqual([]);
    const changed = vi.fn();
    restarted.onChange(changed);

    idle.flush();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(typo()).toEqual([fence.value]);
    restarted.close();
  });
});

describe('AppController recent items', () => {
  test('recent tasks and commands are kept on the device, and gone after logging out', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch().on('POST /api/auth/sign-out', { status: 200, body: { success: true } });
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const changed = vi.fn();
    controller.onChange(changed);
    expect(controller.recent()).toEqual({ taskIds: [], commandIds: [] });

    await controller.noteRecentTask('task-a');
    await controller.noteRecentCommand('create:task');
    expect(controller.recent()).toEqual({ taskIds: ['task-a'], commandIds: ['create:task'] });
    expect(changed).toHaveBeenCalledTimes(2);
    controller.close();

    const restarted = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await restarted.start();
    expect(restarted.recent()).toEqual({ taskIds: ['task-a'], commandIds: ['create:task'] });
    server.online = true;
    await restarted.logOut('discard');
    expect(restarted.recent()).toEqual({ taskIds: [], commandIds: [] });
    expect(await platform.keyValue.get('recent.tasks')).toBeNull();
  });
});

describe('AppController page memory', () => {
  test('open branches, direction and dismissed hints are kept on the device, notify once each, and are gone after logging out', async () => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch().on('POST /api/auth/sign-out', { status: 200, body: { success: true } });
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const { replica } = ready(controller);
    const listId = await replica.createList('House');
    if (!listId.ok) throw new Error('expected a list');
    const live = await replica.createTask(listId.value, 'Buy paint');
    const trashed = await replica.createTask(listId.value, 'Sand fence');
    if (!live.ok || !trashed.ok) throw new Error('expected tasks');
    expect((await replica.trashTask(trashed.value)).ok).toBe(true);
    const changed = vi.fn();
    controller.onChange(changed);
    const nothing = { open: { after: [], before: [] }, reversed: false, dismissedHints: [] };
    expect(controller.pageMemory()).toEqual(nothing);

    // A task in the Trash can come back, so it counts as on the device; one that never was doesn't.
    await controller.changeOpenPlaces('after', () => [[trashed.value, live.value], ['gone', live.value]]);
    await controller.changeOpenPlaces('before', () => [[live.value]]);
    await controller.setTreeReversed(true);
    await controller.dismissHint('tree');
    const kept = { open: { after: [[trashed.value, live.value], [live.value]], before: [[live.value]] }, reversed: true, dismissedHints: ['tree'] };
    expect(controller.pageMemory()).toEqual(kept);
    expect(changed).toHaveBeenCalledTimes(4);
    controller.close();

    const restarted = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await restarted.start();
    expect(restarted.pageMemory()).toEqual(kept);
    server.online = true;
    await restarted.logOut('discard');
    expect(restarted.pageMemory()).toEqual(nothing);
    for (const key of ['tree.open.after', 'tree.open.before', 'tree.reversed', 'hints.dismissed']) expect(await platform.keyValue.get(key)).toBeNull();
  });

  test.each<[string, (controller: AppController, taskId: Id) => Promise<void>, (taskId: Id) => Partial<PageMemoryView>]>([
    ['changeOpenPlaces', (controller, taskId) => controller.changeOpenPlaces('before', () => [[taskId]]), (taskId) => ({ open: { after: [], before: [[taskId]] } })],
    ['setTreeReversed', (controller) => controller.setTreeReversed(true), () => ({ reversed: true })],
    ['dismissHint', (controller) => controller.dismissHint('tree'), () => ({ dismissedHints: ['tree'] })],
  ])('%s shows at once and notifies once, however slow storage is', async (_, change, shown) => {
    const platform = await storedPlatform(meOf('alice'));
    const server = new FakeFetch();
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    const { replica } = ready(controller);
    const listId = await replica.createList('House');
    if (!listId.ok) throw new Error('expected a list');
    const task = await replica.createTask(listId.value, 'Buy paint');
    if (!task.ok) throw new Error('expected a task');
    vi.spyOn(platform.keyValue, 'set').mockReturnValue(new Promise(() => undefined));
    const seen: PageMemoryView[] = [];
    controller.onChange(() => seen.push(controller.pageMemory()));
    void change(controller, task.value);
    expect(seen).toEqual([{ open: { after: [], before: [] }, reversed: false, dismissedHints: [], ...shown(task.value) }]);
    controller.close();
  });
});

describe('AppController people', () => {
  test('a grant to bob asks for him once, then he is known and listeners fire', async () => {
    const alice = meOf('alice');
    const bob = personOf('bob');
    const platform = await storedPlatform(alice);
    await grantTo(platform, alice, bob.id);
    const server = new FakeFetch().on('POST /api/people', { status: 200, body: { people: [bob] } }).on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    // What each listener call sees of bob.
    const seen: unknown[] = [];
    controller.onChange(() => seen.push(controller.person(bob.id)));
    await controller.start();
    await vi.waitFor(() => {
      expect(controller.person(bob.id)).toEqual(bob);
    });
    // A listener was told once bob became known.
    expect(seen).toContainEqual(bob);

    // A later state change doesn't ask for bob again.
    await ready(controller).replica.createList('House');
    const askedForBob = server.callsTo('POST /api/people').filter((call) => (JSON.parse(call.init.body ?? '') as { ids: string[] }).ids.includes(bob.id));
    expect(askedForBob).toHaveLength(1);
  });

  test('offline, person stays null, nothing escapes, and the request is not repeated until the next state change', async () => {
    const alice = meOf('alice');
    const bob = personOf('bob');
    const platform = await storedPlatform(alice);
    await grantTo(platform, alice, bob.id);
    const server = new FakeFetch();
    server.online = false;
    const onError = vi.fn();
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch, onError });
    await controller.start();
    // One request on opening and one when the sync's status change comes in; then it settles.
    await vi.waitFor(() => {
      expect(server.callsTo('POST /api/people').length).toBeGreaterThan(0);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const asked = server.callsTo('POST /api/people').length;
    expect(asked).toBeLessThanOrEqual(2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(server.callsTo('POST /api/people')).toHaveLength(asked);
    expect(controller.person(bob.id)).toBeNull();

    server.online = true;
    server.on('POST /api/people', { status: 200, body: { people: [bob] } });
    // The request goes out on the next state change; the answer arrives later, and listeners hear it.
    const seen: (string | null)[] = [];
    controller.onChange(() => seen.push(controller.person(bob.id)?.username ?? null));
    await ready(controller).replica.createList('House');

    await vi.waitFor(() => {
      expect(controller.person(bob.id)).toEqual(bob);
    });
    expect(seen.at(-1)).toBe('bob');
    expect(seen).toContain(null);
    expect(onError).not.toHaveBeenCalled();
  });

  test('requestPeople asks for names, e.g. of history authors', async () => {
    const alice = meOf('alice');
    const dave = personOf('dave');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('POST /api/people', { status: 200, body: { people: [dave] } });
    server.online = false;
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();
    server.online = true;

    controller.requestPeople([dave.id]);
    await vi.waitFor(() => {
      expect(controller.person(dave.id)).toEqual(dave);
    });
  });
});

describe('AppController firstSync', () => {
  test('resolves at once for a replica that held data when opened', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    await grantTo(platform, alice, newId());
    platform.mode = 'ok';
    platform.pullGate = new Promise(() => undefined);
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    void controller.start();
    await vi.waitFor(() => {
      expect(controller.state().kind).toBe('ready');
    });

    expect(await settling(controller.firstSync(5000))).toBe('resolved');
  });

  test('for an empty replica, resolves when the first sync attempt succeeds', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.mode = 'ok';
    let release: () => void = () => undefined;
    platform.pullGate = new Promise<void>((resolve) => (release = resolve));
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    const started = controller.start();
    await vi.waitFor(() => {
      expect(controller.state().kind).toBe('ready');
    });

    const first = controller.firstSync(5000);
    expect(await settling(first)).toBe('pending');
    release();
    expect(await settling(first)).toBe('resolved');
    await started;
  });

  test('for an empty replica, resolves when the first sync attempt fails, and at once when offline', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.mode = 'ok';
    let fail: (error: Error) => void = () => undefined;
    platform.pullGate = new Promise<void>((_, reject) => (fail = reject));
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    const started = controller.start();
    await vi.waitFor(() => {
      expect(controller.state().kind).toBe('ready');
    });
    const first = controller.firstSync(5000);
    expect(await settling(first)).toBe('pending');
    fail(new NetworkError());
    expect(await settling(first)).toBe('resolved');
    await started;

    const offline = await storedPlatform(alice);
    const offlineServer = new FakeFetch();
    offlineServer.online = false;
    const other = new AppController({ baseUrl: BASE_URL, platform: offline, fetch: offlineServer.fetch });
    await other.start();
    expect(await settling(other.firstSync(5000))).toBe('resolved');
  });

  test('resolves when the session has ended and goLive does not sync', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    const server = new FakeFetch().on('GET /api/me', { status: 401, body: { code: 'session-expired' } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    await controller.start();

    expect(ready(controller).sessionEnded).toBe(true);
    expect(await settling(controller.firstSync(5000))).toBe('resolved');
  });

  test('resolves after the timeout when a pull never answers', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.mode = 'ok';
    platform.pullGate = new Promise(() => undefined);
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    void controller.start();
    await vi.waitFor(() => {
      expect(controller.state().kind).toBe('ready');
    });

    const started = Date.now();
    await controller.firstSync(50);
    expect(Date.now() - started).toBeGreaterThanOrEqual(40);
  });

  test('resolves when the user logs out meanwhile', async () => {
    const alice = meOf('alice');
    const platform = await storedPlatform(alice);
    platform.mode = 'ok';
    platform.pullGate = new Promise(() => undefined);
    const server = new FakeFetch().on('GET /api/me', { status: 200, body: alice }).on('POST /api/auth/sign-out', { status: 200, body: { success: true } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    void controller.start();
    await vi.waitFor(() => {
      expect(controller.state().kind).toBe('ready');
    });
    const first = controller.firstSync(5000);
    expect(await settling(first)).toBe('pending');

    await controller.logOut('discard');
    expect(await settling(first)).toBe('resolved');
  });

  test("a previous user's sync ending doesn't resolve the next user's firstSync", async () => {
    const alice = meOf('alice');
    const bob = meOf('bob');
    const platform = await storedPlatform(alice);
    platform.mode = 'ok';
    let releaseAlice: () => void = () => undefined;
    platform.pullGate = new Promise<void>((resolve) => (releaseAlice = resolve));
    const server = new FakeFetch()
      .on('GET /api/me', { status: 200, body: alice })
      .on('POST /api/auth/sign-out', { status: 200, body: { success: true } })
      .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'bob-token' } });
    const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch });
    const started = controller.start();
    await vi.waitFor(() => {
      expect(controller.state().kind).toBe('ready');
    });

    await controller.logOut('discard');
    let releaseBob: () => void = () => undefined;
    platform.pullGate = new Promise<void>((resolve) => (releaseBob = resolve));
    server.on('GET /api/me', { status: 200, body: bob });
    const loggingIn = controller.logIn('bob', 'secret');
    await vi.waitFor(() => {
      expect(controller.state().kind).toBe('ready');
    });
    const first = controller.firstSync(5000);

    releaseAlice();
    await started;
    expect(await settling(first)).toBe('pending');
    releaseBob();
    expect(await settling(first)).toBe('resolved');
    await loggingIn;
  });

  describe('time zone', () => {
    const account = { username: 'carol', email: 'carol@example.com', password: 'secret-secret', givenName: 'Carol', familyName: '', acceptTerms: true };

    async function signedUp(deviceTimeZone: () => string) {
      const carol = meOf('carol');
      const platform = new TestPlatform();
      platform.mode = 'ok';
      const server = new FakeFetch()
        .on('POST /api/auth/sign-up/email', { status: 200, body: {}, headers: { 'set-auth-token': 'tok' } })
        .on('GET /api/me', { status: 200, body: carol });
      const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch, deviceTimeZone });
      await controller.start();
      await controller.signUp(account);
      return { controller, platform };
    }

    test("signUp writes the device's zone", async () => {
      const { controller, platform } = await signedUp(() => 'Europe/Paris');
      expect(controller.settings().timeZone).toBe('Europe/Paris');
      const stored = await platform.store.load();
      const ops = [...(stored?.pending ?? []), ...(stored?.confirmed ?? [])];
      expect(ops.some((op) => op.record.type === 'settings' && op.content?.field === 'timeZone' && op.content.value === 'Europe/Paris')).toBe(true);
    });

    test('logging in writes no time zone', async () => {
      const bob = meOf('bob');
      const platform = new TestPlatform();
      const server = new FakeFetch()
        .on('POST /api/auth/sign-in/username', { status: 200, body: {}, headers: { 'set-auth-token': 'tok' } })
        .on('GET /api/me', { status: 200, body: bob });
      const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: server.fetch, deviceTimeZone: () => 'Europe/Paris' });
      await controller.start();
      await controller.logIn('bob', 'secret');
      expect(controller.settings().timeZone).toBe('UTC');
      expect((await platform.store.load())?.pending).toEqual([]);
    });

    test('the time zone cannot be overridden on a device', async () => {
      const { controller } = await signedUp(() => 'Europe/Paris');
      const result = await controller.setDeviceOverride('timeZone', 'Asia/Tokyo');
      expect(result).toEqual({ ok: false, errors: [{ field: 'timeZone', code: 'forbidden' }] });
      expect(controller.deviceOverride('timeZone')).toBeUndefined();
      expect(controller.settings().timeZone).toBe('Europe/Paris');
    });

    test('deviceZone reports the device, and the offer follows it until dismissed', async () => {
      let zone = 'Europe/Paris';
      const { controller } = await signedUp(() => zone);
      expect(controller.deviceZone()).toBe('Europe/Paris');
      expect(controller.timeZoneOffer()).toBeNull();
      zone = 'Asia/Tokyo';
      expect(controller.timeZoneOffer()).toBe('Asia/Tokyo');
      let changes = 0;
      controller.onChange(() => (changes += 1));
      await controller.dismissTimeZoneOffer();
      expect(controller.timeZoneOffer()).toBeNull();
      expect(changes).toBeGreaterThan(0);
    });

    test("an account zone this device doesn't know: dates follow the device, nothing is offered to switch, the account is unchanged", async () => {
      const carol = meOf('carol');
      const platform = await storedPlatform(carol);
      // The server refuses such a zone on push; one set from a newer device arrives in the feed.
      const op = { id: newId(), action: newId(), hlc: '000000000000001:000000:node', record: { type: 'settings' as const, id: carol.userId }, meta: null, content: { field: 'timeZone', value: 'Mars/Olympus_Mons', replaces: null } };
      await platform.store.putPending([op]);
      const controller = new AppController({ baseUrl: BASE_URL, platform, fetch: new FakeFetch().fetch, deviceTimeZone: () => 'Europe/Paris' });
      await controller.start();
      expect(controller.settings().timeZone).toBe('Europe/Paris');
      expect(controller.timeZoneUnknown()).toBe(true);
      expect(controller.timeZoneOffer()).toBeNull();
      expect(controller.accountSetting('timeZone')).toBe('Mars/Olympus_Mons');
    });

    test('the offer follows the account: a change that sets it to the device zone clears it', async () => {
      const { controller } = await signedUp(() => 'Europe/Paris');
      await controller.setAccountSetting('timeZone', 'Asia/Tokyo');
      expect(controller.timeZoneOffer()).toBe('Europe/Paris');
      // As a synced change from another device would.
      await controller.setAccountSetting('timeZone', 'Europe/Paris');
      expect(controller.timeZoneOffer()).toBeNull();
    });
  });
});
