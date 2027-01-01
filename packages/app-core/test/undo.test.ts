import { newId, type Id } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, SessionError, type PullPage, type Transport } from '@tdl/sync';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryKeyValue } from '../src/platform.ts';
import { ApiError, ServerApi } from '../src/server-api.ts';
import { UndoController, type HeldRequest, type NoticeText } from '../src/undo.ts';
import { BASE_URL, FakeFetch } from './fake-fetch.ts';

type Mode = 'offline' | 'ok' | 'session-revoked';

/** A sync transport answering according to `mode.current`. */
function fakeTransport(mode: { current: Mode }): Transport {
  const fail = (): Error | null => {
    if (mode.current === 'offline') return new NetworkError();
    if (mode.current === 'session-revoked') return new SessionError('session-revoked');
    return null;
  };
  return {
    push: (ops) => {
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

const RENAMED: NoticeText = { key: 'notices.renamed' };
const COMPLETED: NoticeText = { key: 'notices.completed', params: { title: 'Buy milk' } };
const REMOVED: NoticeText = { key: 'notices.collaboratorRemoved' };
const INVITED: NoticeText = { key: 'notices.invited' };

const LIST_ID = newId();
const GRANT_ID = newId();
const removeGrant: HeldRequest = { kind: 'removeGrants', grantIds: [GRANT_ID] };
const target = { kind: 'list' as const, id: LIST_ID };
const invite: HeldRequest = { kind: 'invite', target, username: 'bob', role: 'editor' };

async function setup({ durationMs = 1500, keyValue = new MemoryKeyValue() }: { durationMs?: number; keyValue?: MemoryKeyValue } = {}) {
  const userId = newId();
  const mode = { current: 'offline' as Mode };
  const store = new MemoryStore();
  const replica = await Replica.open({ store, transport: fakeTransport(mode), userId, deviceId: 'phone' });
  const listId = (await replica.createList('Home')) as { ok: true; value: Id };
  const server = new FakeFetch()
    .on(`DELETE /api/grants/${GRANT_ID}`, { status: 204 })
    .on('POST /api/invitations', { status: 201, body: { id: newId() } });
  const errors: unknown[] = [];
  const api = { current: new ServerApi({ baseUrl: BASE_URL, token: 'tok', fetch: server.fetch }) };
  /** The session ends once the server API has been asked for this many times. */
  const session = { asked: 0, endAfter: Infinity };
  const undo = new UndoController({
    replica,
    server: () => {
      if (session.asked >= session.endAfter) throw new ApiError(401, 'session-ended');
      session.asked += 1;
      return api.current;
    },
    keyValue,
    durationMs: () => durationMs,
    onError: (error) => errors.push(error),
  });
  return { replica, store, mode, list: listId.value, server, api, errors, undo, keyValue, session };
}

/** Makes the `nth` held write from now fail, as when the device's storage is full. */
function failPutHeld(store: MemoryStore, nth: number): void {
  const putHeld = store.putHeld.bind(store);
  let writes = 0;
  store.putHeld = (action, ops) => {
    writes += 1;
    return writes === nth ? Promise.reject(new Error('disk-full')) : putHeld(action, ops);
  };
}

const title = (replica: Replica, id: Id): string | undefined => replica.state().tasks.get(id)?.title;

describe('UndoController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('an edit is held for the notice duration, then applied', async () => {
    const { replica, undo, list } = await setup({ durationMs: 1500 });
    const before = replica.pending().length;
    const id = await undo.edit(COMPLETED, async (options) => {
      const created = await replica.createTask(list, 'Buy milk', '', options);
      return created.ok ? created.value : null;
    });
    expect(id).not.toBeNull();
    const action = replica.heldAction();
    expect(undo.held()).toEqual({ kind: 'edit', action, notice: COMPLETED });
    expect(replica.pending()).toHaveLength(before);

    await vi.advanceTimersByTimeAsync(1499);
    expect(undo.held()).not.toBeNull();
    expect(replica.pending()).toHaveLength(before);

    await vi.advanceTimersByTimeAsync(1);
    expect(undo.held()).toBeNull();
    expect(replica.heldAction()).toBeNull();
    expect(replica.pending().map((op) => op.record.id)).toContain(id);
  });

  test('an edit that fails validation holds nothing and shows no notice', async () => {
    const { replica, undo, list } = await setup();
    const changes = vi.fn();
    undo.onChange(changes);
    const result = await undo.edit(RENAMED, (options) => replica.createTask(list, '   ', '', options));
    expect(result.ok).toBe(false);
    expect(undo.held()).toBeNull();
    expect(replica.heldAction()).toBeNull();
    expect(changes).not.toHaveBeenCalled();
  });

  test('an edit whose second write fails is taken back whole, so trying again makes no duplicate', async () => {
    const { replica, store, undo, list, errors } = await setup();
    const before = replica.pending().length;
    const add = () =>
      undo.edit(COMPLETED, async (options) => {
        const created = await replica.createTask(list, 'Buy milk', '', options);
        if (created.ok) await replica.setTaskField(created.value, 'notes', 'Semi-skimmed', options);
      });
    failPutHeld(store, 2);

    await expect(add()).rejects.toThrow('disk-full');
    expect(undo.held()).toBeNull();
    expect(replica.heldAction()).toBeNull();
    expect(replica.state().tasks.size).toBe(0);
    expect((await store.load())?.held).toBeNull();

    await add();
    expect([...replica.state().tasks.values()].map((task) => task.title)).toEqual(['Buy milk']);
    expect(replica.pending()).toHaveLength(before);
    expect(errors).toEqual([]);
  });

  test('an edit that fails after another took its place leaves that one held', async () => {
    const { replica, undo, list } = await setup();
    let fail = (): void => undefined;
    const failing = undo.edit(COMPLETED, async (options) => {
      await replica.createTask(list, 'Buy milk', '', options);
      await new Promise<void>((_resolve, reject) => {
        fail = () => { reject(new Error('disk-full')); };
      });
    });
    await vi.waitFor(() => { expect(replica.heldAction()).not.toBeNull(); });
    const next = undo.edit(COMPLETED, (options) => replica.createTask(list, 'Buy eggs', '', options));
    fail();
    await expect(failing).rejects.toThrow('disk-full');
    await next;
    expect([...replica.state().tasks.values()].map((task) => task.title).sort()).toEqual(['Buy eggs', 'Buy milk']);
    expect(undo.held()).toMatchObject({ kind: 'edit', action: replica.heldAction() });
  });

  test("an edit that can't be taken back either says why it failed, and reports the other failure", async () => {
    const { replica, store, undo, list, errors } = await setup();
    failPutHeld(store, 2);
    store.dropHeld = () => Promise.reject(new Error('disk-gone'));
    const adding = undo.edit(COMPLETED, async (options) => {
      const created = await replica.createTask(list, 'Buy milk', '', options);
      if (created.ok) await replica.setTaskField(created.value, 'notes', 'Semi-skimmed', options);
    });
    await expect(adding).rejects.toThrow('disk-full');
    expect(errors).toEqual([new Error('disk-gone')]);
  });

  test('a new edit applies the held one, and only the new one can be undone', async () => {
    const { replica, undo, list } = await setup();
    const milk = (await replica.createTask(list, 'Buy milk')) as { ok: true; value: Id };
    const eggs = (await replica.createTask(list, 'Buy eggs')) as { ok: true; value: Id };
    const before = replica.pending().length;
    const done = '2026-12-23T10:00:00.000Z';

    await undo.edit(COMPLETED, (options) => replica.setTaskField(milk.value, 'completedAt', done, options));
    await vi.advanceTimersByTimeAsync(500);
    await undo.edit(COMPLETED, (options) => replica.setTaskField(eggs.value, 'completedAt', done, options));

    // Completing "Buy milk" is applied at once: it waits to sync.
    expect(replica.pending()).toHaveLength(before + 1);
    expect(replica.pending().at(-1)?.record.id).toBe(milk.value);
    expect(undo.held()).toMatchObject({ kind: 'edit', action: replica.heldAction() });

    // The first notice's timer no longer applies anything: the second has its own full duration.
    await vi.advanceTimersByTimeAsync(1000);
    expect(undo.held()).not.toBeNull();

    await undo.undo();
    expect(undo.held()).toBeNull();
    expect(replica.state().tasks.get(eggs.value)?.completedAt).toBeNull();
    expect(replica.state().tasks.get(milk.value)?.completedAt).toBe(done);
    expect(replica.pending()).toHaveLength(before + 1);
  });

  test("amend replaces the held edit's notice, which still goes when it would have", async () => {
    const { replica, undo, list } = await setup({ durationMs: 1500 });
    const before = replica.pending().length;
    await undo.edit(COMPLETED, (options) => replica.createTask(list, 'Buy milk', '', options));
    const first = undo.held();
    const action = replica.heldAction() as Id;
    const seen: unknown[] = [];
    undo.onChange(() => seen.push(undo.held()));
    await vi.advanceTimersByTimeAsync(1000);

    const amended: NoticeText = { ...COMPLETED, more: 'notices.more' };
    undo.amend(action, amended);

    expect(undo.held()).toEqual({ kind: 'edit', action, notice: amended });
    // Another object: the UI compares by identity.
    expect(undo.held()).not.toBe(first);
    expect(seen).toEqual([undo.held()]);

    await vi.advanceTimersByTimeAsync(499);
    expect(undo.held()).not.toBeNull();
    expect(replica.pending()).toHaveLength(before);

    await vi.advanceTimersByTimeAsync(1);
    expect(undo.held()).toBeNull();
    expect(replica.heldAction()).toBeNull();
    expect(replica.pending().length).toBeGreaterThan(before);
  });

  test('amend ignores an action that is no longer held', async () => {
    const { replica, undo, list } = await setup();
    await undo.edit(COMPLETED, (options) => replica.createTask(list, 'Buy milk', '', options));
    const earlier = replica.heldAction() as Id;
    await undo.edit(COMPLETED, (options) => replica.createTask(list, 'Buy eggs', '', options));
    const held = undo.held();
    const changes = vi.fn();
    undo.onChange(changes);

    undo.amend(earlier, RENAMED);
    expect(undo.held()).toBe(held);

    await undo.undo();
    changes.mockClear();
    undo.amend(earlier, RENAMED);
    expect(undo.held()).toBeNull();
    expect(changes).not.toHaveBeenCalled();
  });

  test('undo cancels the edit and clears the timer', async () => {
    const { replica, undo, list } = await setup();
    const task = (await replica.createTask(list, 'Paint fence')) as { ok: true; value: Id };
    const before = replica.pending().length;
    await undo.edit(RENAMED, (options) => replica.setTaskField(task.value, 'title', 'Stain fence', options));
    expect(title(replica, task.value)).toBe('Stain fence');

    await undo.undo();
    expect(undo.held()).toBeNull();
    expect(title(replica, task.value)).toBe('Paint fence');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(replica.pending()).toHaveLength(before);
  });

  test('a request is stored, shown as held, and made when applied', async () => {
    const { undo, server, keyValue } = await setup();
    await undo.request(removeGrant, REMOVED);
    expect(undo.held()).toEqual({ kind: 'request', request: removeGrant, notice: REMOVED });
    expect(await keyValue.get('undo.request')).toEqual([removeGrant]);
    expect(server.calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(1500);
    expect(undo.held()).toBeNull();
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toHaveLength(1);
    expect(await keyValue.get('undo.request')).toBeNull();
  });

  test('apply makes a held request at once', async () => {
    const { undo, server } = await setup();
    await undo.request(invite, INVITED);
    await undo.apply();
    expect(undo.held()).toBeNull();
    expect(server.callsTo('POST /api/invitations')).toHaveLength(1);
    expect(JSON.parse(String(server.calls[0]?.init.body))).toEqual({ target, username: 'bob', role: 'editor' });
  });

  test('apply again sends nothing', async () => {
    const { undo, server } = await setup();
    await undo.request(invite, INVITED);
    await undo.apply();
    await undo.apply();
    expect(server.callsTo('POST /api/invitations')).toHaveLength(1);
  });

  test('undo of a request never calls the server', async () => {
    const { undo, server, keyValue } = await setup();
    await undo.request(removeGrant, REMOVED);
    await undo.undo();
    expect(undo.held()).toBeNull();
    expect(await keyValue.get('undo.request')).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    await undo.resume();
    expect(server.calls).toEqual([]);
  });

  test('a request that fails when made reports the error', async () => {
    const { undo, server, errors, keyValue } = await setup();
    server.on(`DELETE /api/grants/${GRANT_ID}`, { status: 403, body: { code: 'forbidden' } });
    await undo.request(removeGrant, REMOVED);
    await undo.apply();
    expect(undo.held()).toBeNull();
    expect(errors).toEqual([new ApiError(403, 'forbidden')]);
    expect(await keyValue.get('undo.request')).toBeNull();
  });

  test('resume makes a stored request', async () => {
    const keyValue = new MemoryKeyValue();
    await keyValue.set('undo.request', [invite]);
    const { undo, server } = await setup({ keyValue });
    expect(undo.held()).toBeNull();
    await undo.resume();
    expect(server.callsTo('POST /api/invitations')).toHaveLength(1);
    expect(await keyValue.get('undo.request')).toBeNull();
    await undo.resume();
    expect(server.callsTo('POST /api/invitations')).toHaveLength(1);
  });

  test('resume ignores a stored value it cannot read', async () => {
    const keyValue = new MemoryKeyValue();
    await keyValue.set('undo.request', { kind: 'nonsense' });
    const { undo, server, errors } = await setup({ keyValue });
    await undo.resume();
    expect(server.calls).toEqual([]);
    expect(errors).toEqual([]);
    expect(await keyValue.get('undo.request')).toBeNull();
  });

  test('resume after an expired session waits until logged in again, then makes it', async () => {
    const { undo, server, errors, keyValue } = await setup();
    server.on(`DELETE /api/grants/${GRANT_ID}`, { status: 401, body: { code: 'session-expired' } });
    // The notice goes while the session has expired: the request is kept, not reported.
    await undo.request(removeGrant, REMOVED);
    await vi.advanceTimersByTimeAsync(1500);
    expect(undo.held()).toBeNull();
    expect(errors).toEqual([]);
    expect(await keyValue.get('undo.request')).toEqual([removeGrant]);

    // Started again under the same expired session: still kept.
    await undo.resume();
    expect(await keyValue.get('undo.request')).toEqual([removeGrant]);

    // Logged in again.
    server.on(`DELETE /api/grants/${GRANT_ID}`, { status: 204 });
    await undo.resume();
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toHaveLength(3);
    expect(await keyValue.get('undo.request')).toBeNull();
    expect(errors).toEqual([]);
  });

  test("a revoked session drops a stored request with the device's data", async () => {
    const { replica, undo, server, mode, keyValue } = await setup();
    await undo.request(removeGrant, REMOVED);
    mode.current = 'session-revoked';
    await replica.sync();
    expect(replica.status()).toBe('revoked');
    expect(undo.held()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    await keyValue.clear(); // The app wipes the values beside the replica.

    await vi.advanceTimersByTimeAsync(5000);
    await undo.resume();
    expect(server.calls).toEqual([]);
  });

  test('a new edit applies a held request first, and a request applies a held edit first', async () => {
    const { replica, undo, server, list } = await setup();
    await undo.request(removeGrant, REMOVED);
    const task = await undo.edit(COMPLETED, (options) => replica.createTask(list, 'Buy milk', '', options));
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toHaveLength(1);
    expect(undo.held()).toMatchObject({ kind: 'edit', notice: COMPLETED });

    const before = replica.pending().length;
    await undo.request(invite, INVITED);
    expect(replica.heldAction()).toBeNull();
    expect(replica.pending().length).toBeGreaterThan(before);
    expect(replica.pending().at(-1)?.record.id).toBe(task.ok ? task.value : null);
    expect(undo.held()).toEqual({ kind: 'request', request: invite, notice: INVITED });
  });

  test('an edit made without Undo applies the held one, and its notice goes', async () => {
    const { replica, undo, list } = await setup();
    await undo.edit(COMPLETED, (options) => replica.createTask(list, 'Buy milk', '', options));
    expect(undo.held()).not.toBeNull();
    await replica.setSetting('theme', 'dark');
    expect(replica.heldAction()).toBeNull();
    expect(undo.held()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('two requests held under an ended session are both made after logging in again', async () => {
    const { undo, server, errors, keyValue } = await setup();
    server.on(`DELETE /api/grants/${GRANT_ID}`, { status: 401, body: { code: 'session-expired' } });
    server.on('POST /api/invitations', { status: 401, body: { code: 'session-expired' } });
    await undo.request(removeGrant, REMOVED);
    await undo.request(invite, INVITED);
    await undo.apply();
    expect(undo.held()).toBeNull();
    expect(await keyValue.get('undo.request')).toEqual([removeGrant, invite]);

    server.on(`DELETE /api/grants/${GRANT_ID}`, { status: 204 });
    server.on('POST /api/invitations', { status: 201, body: { id: newId() } });
    await undo.resume();
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toHaveLength(2);
    expect(server.callsTo('POST /api/invitations')).toHaveLength(2);
    expect(await keyValue.get('undo.request')).toBeNull();
    expect(errors).toEqual([]);
  });

  test('a grant already removed when a request is retried counts as removed', async () => {
    const { undo, server, errors, keyValue } = await setup();
    const other = newId();
    server.on(`DELETE /api/grants/${GRANT_ID}`, { status: 404, body: { code: 'not-found' } }).on(`DELETE /api/grants/${other}`, { status: 204 });
    await undo.request({ kind: 'removeGrants', grantIds: [GRANT_ID, other] }, REMOVED);
    await undo.apply();
    expect(server.callsTo(`DELETE /api/grants/${other}`)).toHaveLength(1);
    expect(errors).toEqual([]);
    expect(await keyValue.get('undo.request')).toBeNull();
  });

  test('removing several people stops when the session ends in between, and the rest waits', async () => {
    const { undo, server, errors, keyValue, session } = await setup();
    const other = newId();
    server.on(`DELETE /api/grants/${other}`, { status: 204 });
    session.endAfter = 1;
    await undo.request({ kind: 'removeGrants', grantIds: [GRANT_ID, other] }, REMOVED);
    await undo.apply();
    expect(server.callsTo(`DELETE /api/grants/${GRANT_ID}`)).toHaveLength(1);
    expect(server.callsTo(`DELETE /api/grants/${other}`)).toEqual([]);
    expect(errors).toEqual([]);

    // Logged in again: the first is already gone, and the second is removed.
    session.endAfter = Infinity;
    server.on(`DELETE /api/grants/${GRANT_ID}`, { status: 404, body: { code: 'not-found' } });
    await undo.resume();
    expect(server.callsTo(`DELETE /api/grants/${other}`)).toHaveLength(1);
    expect(await keyValue.get('undo.request')).toBeNull();
  });

  test('onChange reports holding, applying and undoing', async () => {
    const { replica, undo, list } = await setup();
    const changes = vi.fn();
    const stop = undo.onChange(changes);
    await undo.edit(COMPLETED, (options) => replica.createTask(list, 'Buy milk', '', options));
    expect(changes).toHaveBeenCalledTimes(1);
    await undo.undo();
    expect(changes).toHaveBeenCalledTimes(2);
    stop();
    await undo.edit(COMPLETED, (options) => replica.createTask(list, 'Buy milk', '', options));
    expect(changes).toHaveBeenCalledTimes(2);
  });
});
