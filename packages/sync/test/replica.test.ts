import { describe, expect, test, vi } from 'vitest';
import { compareHlc } from '../src/hlc.ts';
import { ReplicaClosedError } from '../src/gate.ts';
import { Replica } from '../src/replica.ts';
import { MemoryStore, type ReplicaStore } from '../src/store.ts';
import { InvalidReplyError, NetworkError, RefusedError, SessionError, VersionError, type Transport } from '../src/transport.ts';
import {
  createFakeServer,
  failing,
  offline,
  repeatFirstPage,
  switchable,
  type FakeServer,
} from './fake-transport.ts';
import { accessData, tagIdsOf, type HistoryEntry } from '../src/state.ts';
import { buildGraph, deviceField, linkCheckerFor, newId, nextUpTaskIds, orderSubtasks, type Recurrence } from '@tdl/domain';
import type { JsonValue, Operation } from '../src/operations.ts';
import { at, createLink, createList, createSubtask, createTag, createTagging, createTask, deleteTag, grant, moveTask, setField, trash } from './ops.ts';

const alice = 'alice';
const bob = 'bob';
const T0 = 1_800_000_000_000;

/** Alice's Inbox with "Buy paint" and "Paint fence", and bob's Shed shared with her as a viewer. */
function world(): FakeServer {
  const server = createFakeServer();
  server.seed(
    createList('inbox', at(1), alice),
    setField('list', 'inbox', 'title', 'Inbox', at(2), alice),
    createTask('paint', 'inbox', at(3), alice),
    setField('task', 'paint', 'title', 'Buy paint', at(4), alice),
    createTask('fence', 'inbox', at(5), alice),
    setField('task', 'fence', 'title', 'Paint fence', at(6), alice),
    createList('shed', at(7, 'b'), bob),
    grant('g1', alice, { kind: 'list', id: 'shed' }, 'viewer', at(8, 'b'), bob),
  );
  return server;
}

async function device(
  server: FakeServer,
  opts: { transport?: Transport; store?: ReplicaStore; onError?: (error: unknown) => void; newId?: () => string; onLinkKept?: (linkId: string) => void } = {},
) {
  const store = opts.store ?? new MemoryStore();
  const net = switchable(opts.transport ?? server.transport(alice));
  let time = T0;
  const replica = await Replica.open({
    store,
    transport: net,
    userId: alice,
    deviceId: 'phone',
    now: () => (time += 1_000),
    ...(opts.onError === undefined ? {} : { onError: opts.onError }),
    ...(opts.newId === undefined ? {} : { newId: opts.newId }),
    ...(opts.onLinkKept === undefined ? {} : { onLinkKept: opts.onLinkKept }),
  });
  await replica.sync();
  return { replica, store, net };
}

type Mutation = Exclude<keyof ReplicaStore, 'load'>;

/**
 * A MemoryStore that, once `crashAt` names a method, dies at the next call of it: that call and
 * every later write throw `store-crashed` without changing anything, as if the app had crashed
 * (or the page had reloaded). `crashAfterWrites` dies after a number of writes instead.
 */
function crashingStore(): {
  store: ReplicaStore;
  inner: MemoryStore;
  crashAt(method: Mutation): void;
  crashAfterWrites(count: number): void;
} {
  const inner = new MemoryStore();
  let target: Mutation | null = null;
  let writesLeft: number | null = null;
  let dead = false;
  const write =
    <A extends unknown[]>(method: Mutation, fn: (...args: A) => Promise<void>) =>
    (...args: A): Promise<void> => {
      if (method === target || writesLeft === 0) dead = true;
      if (writesLeft !== null && writesLeft > 0) writesLeft -= 1;
      return dead ? Promise.reject(new Error('store-crashed')) : fn(...args);
    };
  const store: ReplicaStore = {
    load: () => inner.load(),
    init: write('init', (u: string, d: string) => inner.init(u, d)),
    appendConfirmed: write('appendConfirmed', (ops: Parameters<ReplicaStore['appendConfirmed']>[0], c: number) => inner.appendConfirmed(ops, c)),
    forget: write('forget', (r: Parameters<ReplicaStore['forget']>[0], c: number) => inner.forget(r, c)),
    purge: write('purge', (r: Parameters<ReplicaStore['purge']>[0], c: number) => inner.purge(r, c)),
    putPending: write('putPending', (ops: Parameters<ReplicaStore['putPending']>[0]) => inner.putPending(ops)),
    removePending: write('removePending', (id: string) => inner.removePending(id)),
    putUnknown: write('putUnknown', (e: Parameters<ReplicaStore['putUnknown']>[0], c: number) => inner.putUnknown(e, c)),
    removeUnknown: write('removeUnknown', (ids: number[]) => inner.removeUnknown(ids)),
    putRejected: write('putRejected', (r: Parameters<ReplicaStore['putRejected']>[0]) => inner.putRejected(r)),
    removeRejected: write('removeRejected', (id: string) => inner.removeRejected(id)),
    putHeld: write('putHeld', (a: string, ops: Parameters<ReplicaStore['putHeld']>[1]) => inner.putHeld(a, ops)),
    releaseHeld: write('releaseHeld', () => inner.releaseHeld()),
    dropHeld: write('dropHeld', () => inner.dropHeld()),
    wipe: write('wipe', () => inner.wipe()),
  };
  return {
    store,
    inner,
    crashAt(method) {
      target = method;
    },
    /** Lets `count` more writes through, then dies as `crashAt` does. */
    crashAfterWrites(count) {
      writesLeft = count;
    },
  };
}

/** Lets whatever is ready to run do so. */
const ticks = async (): Promise<void> => {
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
};

const titles = (replica: Replica): string[] => [...replica.state().tasks.values()].map((t) => t.title);

const unwrap = <T>(result: { ok: true; value: T } | { ok: false }): T => {
  if (!result.ok) throw new Error('expected ok');
  return result.value;
};

describe('Replica', () => {
  describe('edits while offline', () => {
    test('are shown at once and kept pending', async () => {
      const server = world();
      const { replica, net } = await device(server);
      net.use(offline());

      const milk = unwrap(await replica.createTask('inbox', 'Buy milk'));
      const link = await replica.addLink('paint', 'fence');
      await replica.sync();

      expect(titles(replica)).toContain('Buy milk');
      expect(replica.state().tasks.get(milk)?.listId).toBe('inbox');
      if (!link.ok) throw new Error('expected ok');
      expect(replica.state().links.get(link.id)).toMatchObject({ prerequisiteId: 'paint', postrequisiteId: 'fence' });
      expect(replica.pending()).toHaveLength(3);
      expect(replica.status()).toBe('offline');
    });

    test('are pushed once the transport works again', async () => {
      const server = world();
      const { replica, net } = await device(server);
      net.use(offline());
      await replica.createTask('inbox', 'Buy milk');
      await replica.addLink('paint', 'fence');
      await replica.sync();

      net.use(server.transport(alice));
      await replica.sync();

      expect(replica.pending()).toEqual([]);
      expect(replica.status()).toBe('ok');
      expect(titles(replica)).toContain('Buy milk');
      expect(replica.state().links.size).toBe(1);
    });

    test('survive reopening the replica from its store', async () => {
      const server = world();
      const { replica, store, net } = await device(server);
      net.use(offline());
      await replica.createTask('inbox', 'Buy milk');
      await replica.sync();

      const reopened = await Replica.open({ store, transport: offline(), userId: alice, deviceId: 'phone' });

      expect(titles(reopened)).toEqual(expect.arrayContaining(['Buy paint', 'Paint fence', 'Buy milk']));
      expect(reopened.pending()).toEqual(replica.pending());
    });
  });

  describe('settings', () => {
    test('setSetting emits one content operation on the user\'s settings record, and shows at once', async () => {
      const { replica, net } = await device(world());
      net.use(offline());
      expect(await replica.setSetting('theme', 'dark')).toEqual({ ok: true, value: undefined });
      const pending = replica.pending();
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({ record: { type: 'settings', id: alice }, meta: null, content: { field: 'theme', value: 'dark' } });
      expect(replica.state().settings.get('theme')).toBe('dark');
    });

    test("another user's settings operations in the feed do not change the settings", async () => {
      const server = world();
      server.seed(setField('settings', bob, 'theme', 'dark', at(9, 'b'), bob));
      const { replica } = await device(server);
      expect(replica.state().settings.size).toBe(0);
    });

    test('an invalid setting is refused and emits nothing', async () => {
      const { replica } = await device(world());
      expect(await replica.setSetting('theme', 'neon')).toMatchObject({ ok: false });
      expect(replica.pending()).toEqual([]);
      expect(replica.state().settings.size).toBe(0);
    });
  });

  describe('held changes', () => {
    /**
     * A MemoryStore whose writes land at once, in call order, as a database's do, but whose
     * replies wait while `slow` is set, like a round trip to a busy worker. `started` lists
     * the writes in the order they were made.
     */
    function slowStore(): { store: MemoryStore; started: string[]; slow(): void; answer(): void } {
      const store = new MemoryStore();
      const started: string[] = [];
      let waiting: Promise<void> | null = null;
      let open = (): void => undefined;
      for (const name of ['putPending', 'putHeld', 'releaseHeld', 'dropHeld'] as const) {
        const write = (store[name] as (...args: unknown[]) => Promise<void>).bind(store);
        (store as unknown as Record<string, (...args: unknown[]) => Promise<void>>)[name] = async (...args) => {
          started.push(name);
          await write(...args);
          if (waiting !== null) await waiting;
        };
      }
      return {
        store,
        started,
        slow() {
          waiting = new Promise((resolve) => {
            open = resolve;
          });
        },
        answer() {
          waiting = null;
          open();
        },
      };
    }

    test('an edit that applies the held group starts its write at once, as when the page goes away', async () => {
      const slow = slowStore();
      const { replica, net } = await device(world(), { store: slow.store });
      net.use(offline());
      const id = unwrap(await replica.createTask('inbox', 'Buy brush', '', { action: replica.newAction() }));

      slow.slow();
      slow.started.length = 0;
      const typing = replica.setTaskField(id, 'notes', 'Wide one');
      await Promise.resolve();
      // Both writes are made before either replies: a reload now still finds the notes stored.
      expect(slow.started).toEqual(['releaseHeld', 'putPending']);
      const reloaded = await Replica.open({ store: slow.store, transport: offline(), userId: alice, deviceId: 'phone' });
      expect(reloaded.state().tasks.get(id)?.notes).toBe('Wide one');

      slow.answer();
      await typing;
      expect(replica.heldAction()).toBeNull();
      expect(replica.pending().map((op) => op.content?.field ?? op.meta?.kind)).toEqual(['createTask', 'title', 'notes']);
    });

    test('an edit made while a held one is still being stored starts its write at once, after it', async () => {
      const slow = slowStore();
      const { replica, net } = await device(world(), { store: slow.store });
      net.use(offline());

      slow.slow();
      slow.started.length = 0;
      const creating = replica.createTask('inbox', 'Buy brush', '', { action: replica.newAction() });
      const typing = replica.setTaskField('paint', 'notes', 'Two tins');
      const undoing = replica.undoHeld();
      await Promise.resolve();
      expect(slow.started).toEqual(['putHeld', 'releaseHeld', 'putPending', 'dropHeld']);

      slow.answer();
      await Promise.all([creating, typing, undoing]);
      // The typing applied the task first, so Undo finds nothing held.
      expect(replica.pending().map((op) => op.content?.field ?? op.meta?.kind)).toEqual(['createTask', 'title', 'notes']);
      expect((await slow.store.load())?.pending).toEqual(replica.pending());
    });

    test('holdsEdits is true from the start of a held edit until it is applied or undone', async () => {
      const slow = slowStore();
      const { replica } = await device(world(), { store: slow.store });
      expect(replica.holdsEdits()).toBe(false);

      slow.slow();
      const editing = replica.setTaskField('paint', 'title', 'Stain fence', { action: replica.newAction() });
      expect(replica.heldAction()).toBeNull();
      expect(replica.holdsEdits()).toBe(true);
      slow.answer();
      await editing;
      expect(replica.holdsEdits()).toBe(true);
      await replica.applyHeld();
      expect(replica.holdsEdits()).toBe(false);

      await replica.setTaskField('paint', 'title', 'Paint', { action: replica.newAction() });
      await replica.undoHeld();
      expect(replica.holdsEdits()).toBe(false);
    });

    test('an edit whose applying of the held group fails is not kept, though its own write landed', async () => {
      const store = new MemoryStore();
      const { replica, net } = await device(world(), { store });
      net.use(offline());
      const id = unwrap(await replica.createTask('inbox', 'Buy brush', '', { action: replica.newAction() }));
      const releaseHeld = store.releaseHeld.bind(store);
      store.releaseHeld = () => Promise.reject(new Error('store-full'));

      await expect(replica.setTaskField(id, 'notes', 'Wide one')).rejects.toThrow('store-full');
      store.releaseHeld = releaseHeld;

      // Reported as failed, so it isn't stored to sync later, after edits made since.
      expect((await store.load())?.pending).toEqual([]);
      const reloaded = await Replica.open({ store, transport: offline(), userId: alice, deviceId: 'phone' });
      expect(reloaded.state().tasks.get(id)?.notes).toBe('');
    });

    test("an edit with an action shows at once but isn't pushed", async () => {
      const server = world();
      const { replica } = await device(server);
      const action = replica.newAction();

      expect(await replica.setTaskField('paint', 'title', 'Stain fence', { action })).toEqual({ ok: true, value: undefined });
      await replica.sync();

      expect(replica.state().tasks.get('paint')?.title).toBe('Stain fence');
      expect(replica.heldAction()).toBe(action);
      expect(replica.pending()).toEqual([]);
      expect(server.entries.some((e) => e.kind === 'op' && e.op.content?.value === 'Stain fence')).toBe(false);
    });

    test('applyHeld moves the group to the outbox and it syncs', async () => {
      const server = world();
      const { replica, store } = await device(server);
      await replica.setTaskField('paint', 'title', 'Stain fence', { action: replica.newAction() });

      await replica.applyHeld();
      expect(replica.heldAction()).toBeNull();
      expect(replica.pending()).toHaveLength(1);
      expect((await store.load())?.held).toBeNull();
      await replica.sync();

      expect(replica.pending()).toEqual([]);
      expect(server.entries.some((e) => e.kind === 'op' && e.op.content?.value === 'Stain fence')).toBe(true);
      expect(replica.state().tasks.get('paint')?.title).toBe('Stain fence');
    });

    test('undoHeld drops the group: state, store and outbox are as before', async () => {
      const server = world();
      const { replica, store, net } = await device(server);
      net.use(offline());
      await replica.setTaskField('fence', 'notes', 'Two coats');
      const before = { state: replica.state(), stored: await store.load(), pending: replica.pending() };
      const action = replica.newAction();
      const id = unwrap(await replica.createTask('inbox', 'Buy brush', '', { action }));
      expect(replica.state().tasks.has(id)).toBe(true);

      await replica.undoHeld();

      expect(replica.heldAction()).toBeNull();
      expect(replica.state()).toEqual(before.state);
      expect(await store.load()).toEqual(before.stored);
      expect(replica.pending()).toEqual(before.pending);
    });

    test('edits with the same action join one group', async () => {
      const { replica } = await device(world());
      const action = replica.newAction();
      const done = '2026-12-23T10:00:00.000Z';
      await replica.setTaskField('fence', 'completedAt', done, { action });
      await replica.setTaskField('paint', 'completedAt', done, { action });
      expect(replica.state().tasks.get('fence')?.completedAt).toBe(done);
      expect(replica.state().tasks.get('paint')?.completedAt).toBe(done);

      await replica.undoHeld();

      expect(replica.state().tasks.get('fence')?.completedAt).toBeNull();
      expect(replica.state().tasks.get('paint')?.completedAt).toBeNull();
      expect(replica.pending()).toEqual([]);
    });

    test('an edit with another action, or none, applies the held group first', async () => {
      const { replica, net } = await device(world());
      net.use(offline());
      const first = replica.newAction();
      const id = unwrap(await replica.createTask('inbox', 'Buy brush', '', { action: first }));
      const second = replica.newAction();
      await replica.setTaskField('paint', 'title', 'Buy blue paint', { action: second });

      expect(replica.heldAction()).toBe(second);
      expect(replica.pending().map((op) => op.record.id)).toEqual([id, id]);

      // Typing, with no action, applies the held group first: the typed text never goes ahead of it.
      await replica.setTaskField('paint', 'notes', 'Two tins');
      expect(replica.heldAction()).toBeNull();
      expect(replica.pending().map((op) => op.content?.field ?? op.meta?.kind)).toEqual(['createTask', 'title', 'title', 'notes']);
      expect(replica.state().tasks.get('paint')).toMatchObject({ title: 'Buy blue paint', notes: 'Two tins' });
    });

    test('an edit made at once after a held one, before it is stored, still follows it', async () => {
      const { replica, net } = await device(world());
      net.use(offline());
      const action = replica.newAction();
      const creating = replica.createTask('inbox', 'Buy brush', '', { action });
      const typing = replica.setTaskField('paint', 'notes', 'Two tins');
      await Promise.all([creating, typing]);

      expect(replica.heldAction()).toBeNull();
      expect(replica.pending().map((op) => op.content?.field ?? op.meta?.kind)).toEqual(['createTask', 'title', 'notes']);
    });

    test('checks see held operations', async () => {
      const { replica } = await device(world());
      const action = replica.newAction();
      expect((await replica.addLink('paint', 'fence', 'hard', '', { action })).ok).toBe(true);
      expect(await replica.addLink('fence', 'paint')).toEqual({
        ok: false,
        rejection: { code: 'cycle', prerequisiteId: 'fence', postrequisiteId: 'paint' },
      });
    });

    test('a held list edit is checked and validated like any list edit', async () => {
      const { replica } = await device(world());
      const action = replica.newAction();
      expect(await replica.setListField('shed', 'title', 'Garden shed', { action })).toEqual({
        ok: false,
        errors: [{ field: 'listId', code: 'forbidden' }],
      });
      expect(await replica.setListField('inbox', 'title', '   ', { action })).toMatchObject({ ok: false });
      expect(replica.heldAction()).toBeNull();

      expect(await replica.setListField('inbox', 'title', 'In tray', { action })).toEqual({ ok: true, value: undefined });
      expect(replica.state().lists.get('inbox')?.title).toBe('In tray');
      expect(replica.heldAction()).toBe(action);
    });

    test('a held group in storage is applied on open, before sync', async () => {
      const { replica, store } = await device(world());
      await replica.setTaskField('paint', 'title', 'Stain fence', { action: replica.newAction() });
      const held = (await store.load())?.held;
      expect(held?.ops).toHaveLength(1);

      const reopened = await Replica.open({ store, transport: offline(), userId: alice, deviceId: 'phone' });

      expect(reopened.heldAction()).toBeNull();
      expect(reopened.pending()).toEqual(held?.ops);
      expect(reopened.state().tasks.get('paint')?.title).toBe('Stain fence');
      expect(await store.load()).toMatchObject({ held: null, pending: held?.ops });
    });

    test('a remote change under a held one', async () => {
      const server = world();
      const { replica } = await device(server);
      await replica.setTaskField('paint', 'title', 'Stain fence', { action: replica.newAction() });

      server.seed(setField('task', 'paint', 'title', 'Buy primer', at(9, 'b'), bob));
      await replica.sync();
      expect(replica.state().tasks.get('paint')?.title).toBe('Stain fence');

      await replica.undoHeld();
      expect(replica.state().tasks.get('paint')?.title).toBe('Buy primer');
    });

    test('wipe drops the held group', async () => {
      const { replica, store, net } = await device(world());
      await replica.setTaskField('paint', 'title', 'Stain fence', { action: replica.newAction() });
      net.use(failing(new SessionError('session-revoked')));

      await replica.sync();

      expect(replica.heldAction()).toBeNull();
      expect(replica.state().tasks.size).toBe(0);
      expect(await store.load()).toBeNull();
    });

    test('a held edit that fails to store is not shown', async () => {
      const crashing = crashingStore();
      const { replica } = await device(world(), { store: crashing.store });

      crashing.crashAt('putHeld');
      await expect(replica.setTaskField('paint', 'title', 'Stain fence', { action: replica.newAction() })).rejects.toThrow('store-crashed');

      expect(replica.heldAction()).toBeNull();
      expect(replica.state().tasks.get('paint')?.title).toBe('Buy paint');
    });

    test('after a held edit fails to store, the next edit is not queued behind it', async () => {
      const gated = { failNext: false };
      const store = new MemoryStore();
      const putHeld = store.putHeld.bind(store);
      store.putHeld = (action, ops) => (gated.failNext ? Promise.reject(new Error('store-full')) : putHeld(action, ops));
      const { replica } = await device(world(), { store });
      const before = store.putPending.bind(store);
      let started = 0;
      store.putPending = (ops) => {
        started += 1;
        return before(ops);
      };

      gated.failNext = true;
      await expect(replica.setTaskField('paint', 'title', 'Stain fence', { action: replica.newAction() })).rejects.toThrow('store-full');
      const typing = replica.setTaskField('paint', 'notes', 'Two tins');
      // Nothing is held, so its write starts at once, as any edit's does.
      expect(started).toBe(1);
      await typing;
    });
  });

  describe('validation', () => {
    test('a blank title is required and nothing is pending', async () => {
      const { replica } = await device(world());
      expect(await replica.createTask('inbox', '   ')).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
      expect(replica.pending()).toEqual([]);
    });

    test('surrounding whitespace is stripped', async () => {
      const { replica } = await device(world());
      const id = unwrap(await replica.createTask('inbox', '  Buy milk  '));
      expect(replica.state().tasks.get(id)?.title).toBe('Buy milk');
    });

    test('adding a task to a list the user can only view is forbidden', async () => {
      const { replica } = await device(world());
      expect(await replica.createTask('shed', 'Oil hinges')).toEqual({
        ok: false,
        errors: [{ field: 'listId', code: 'forbidden' }],
      });
      expect(replica.pending()).toEqual([]);
    });

    test('a task can be added to a list created locally', async () => {
      const { replica, net } = await device(world());
      net.use(offline());
      const house = unwrap(await replica.createList('House'));
      const id = unwrap(await replica.createTask(house, 'Fix roof'));
      expect(replica.state().lists.get(house)).toMatchObject({ title: 'House', ownerId: alice });
      expect(replica.state().tasks.get(id)?.listId).toBe(house);
    });

    test('a field edit is validated and normalized', async () => {
      const { replica } = await device(world());
      expect(await replica.setTaskField('paint', 'completedAt', 'yesterday')).toEqual({
        ok: false,
        errors: [{ field: 'completedAt', code: 'invalid' }],
      });
      expect(await replica.setTaskField('paint', 'title', '  Buy blue paint ')).toEqual({ ok: true, value: undefined });
      expect(replica.state().tasks.get('paint')?.title).toBe('Buy blue paint');
    });

    test('a link that would form a cycle is rejected with the graph rule', async () => {
      const { replica } = await device(world());
      await replica.addLink('paint', 'fence');
      expect(await replica.addLink('fence', 'paint')).toEqual({
        ok: false,
        rejection: { code: 'cycle', prerequisiteId: 'fence', postrequisiteId: 'paint' },
      });
    });
  });

  describe('rejection', () => {
    test('a rejected edit moves to rejected and the state shows the previous value', async () => {
      const server = world();
      const { replica } = await device(server);
      server.reject = (op) => (op.content?.field === 'title' ? { code: 'not-found' } : undefined);

      await replica.setTaskField('paint', 'title', 'Buy blue paint');
      expect(replica.state().tasks.get('paint')?.title).toBe('Buy blue paint');
      await replica.sync();

      expect(replica.pending()).toEqual([]);
      expect(replica.rejected()).toHaveLength(1);
      expect(replica.rejected()[0]).toMatchObject({
        code: 'not-found',
        op: { content: { field: 'title', value: 'Buy blue paint' } },
        at: new Date(T0 + 2_000).toISOString(),
      });
      expect(replica.state().tasks.get('paint')?.title).toBe('Buy paint');
    });

    test("a rejected edit keeps its record's title as last known, in the store too", async () => {
      const server = world();
      const { replica, store } = await device(server);
      server.reject = () => ({ code: 'not-found' });

      await replica.setTaskField('paint', 'notes', 'Blue');
      await replica.sync();

      expect(replica.rejected()[0]?.title).toBe('Buy paint');
      expect((await store.load())?.rejected[0]?.title).toBe('Buy paint');
    });

    test('discardRejected removes it', async () => {
      const server = world();
      const { replica, store } = await device(server);
      server.reject = () => ({ code: 'not-found' });
      await replica.setTaskField('paint', 'title', 'Buy blue paint');
      await replica.sync();
      const [rejected] = replica.rejected();
      if (rejected === undefined) throw new Error('expected a rejected op');

      await replica.discardRejected(rejected.op.id);

      expect(replica.rejected()).toEqual([]);
      expect((await store.load())?.rejected).toEqual([]);
    });
  });

  describe('duplicate link', () => {
    test('folds the local link into the existing one, keeping the original HLCs', async () => {
      const server = world();
      const { replica } = await device(server);
      server.seed(
        createLink('L0', 'paint', 'fence', at(10, 'b'), bob),
        setField('link', 'L0', 'reason', 'Old reason', at(11, 'b'), bob),
      );
      const added = await replica.addLink('paint', 'fence');
      if (!added.ok) throw new Error('expected ok');
      await replica.setLinkField(added.id, 'reason', 'Need color');
      const original = replica.pending().find((op) => op.content?.value === 'Need color');
      server.reject = (op) =>
        op.record.id !== added.id
          ? undefined
          : op.meta?.kind === 'createLink'
            ? { code: 'duplicate-link', existingLinkId: 'L0' }
            : { code: 'not-found' };

      await replica.sync();

      expect(replica.state().links.has(added.id)).toBe(false);
      const folded = server.entries.find(
        (e) => e.kind === 'op' && e.op.record.id === 'L0' && e.op.content?.field === 'reason' && e.op.hlc === original?.hlc,
      );
      expect(folded).toBeDefined();
      expect(folded?.kind === 'op' && folded.op.id).not.toBe(original?.id);
      expect(replica.state().links.get('L0')?.reason).toBe('Need color');
      expect(replica.rejected()).toEqual([]);
      expect(replica.pending()).toEqual([]);
    });
  });

  describe('duplicate link without user-set fields', () => {
    test('keeps the existing link\'s reason when the local link set none', async () => {
      const server = world();
      const { replica } = await device(server);
      server.seed(
        createLink('L0', 'paint', 'fence', at(10, 'b'), bob),
        setField('link', 'L0', 'reason', 'Old reason', at(11, 'b'), bob),
      );
      const added = await replica.addLink('paint', 'fence');
      if (!added.ok) throw new Error('expected ok');
      expect(replica.pending()).toHaveLength(1);
      server.reject = (op) => (op.record.id === added.id ? { code: 'duplicate-link', existingLinkId: 'L0' } : undefined);

      await replica.sync();

      expect(replica.state().links.get('L0')).toMatchObject({ kind: 'hard', reason: 'Old reason' });
      expect(replica.pending()).toEqual([]);
    });
  });

  describe('crash while storing a new item', () => {
    // A crash (or a reload) at any point while the edit is stored, e.g. after its first write.
    test.each([0, 1])('a crash after %i writes leaves the new task whole or absent as the batch landed', async (writes) => {
      const server = world();
      const crashing = crashingStore();
      const { replica, net } = await device(server, { store: crashing.store });
      net.use(offline());

      crashing.crashAfterWrites(writes);
      await replica.createTask('inbox', 'Buy milk', 'Semi-skimmed').catch(() => undefined);

      const restarted = await Replica.open({ store: crashing.inner, transport: offline(), userId: alice, deviceId: 'phone' });
      const created = [...restarted.state().tasks.values()].filter((t) => t.id !== 'paint' && t.id !== 'fence');
      // An edit's operations are one write: none completed means no task, the batch written means the whole task.
      expect(created.map((t) => [t.title, t.notes])).toEqual(writes === 0 ? [] : [['Buy milk', 'Semi-skimmed']]);
    });

    test.each([0, 1])('a crash after %i writes leaves the new list whole or absent as the batch landed', async (writes) => {
      const server = world();
      const crashing = crashingStore();
      const { replica, net } = await device(server, { store: crashing.store });
      net.use(offline());

      crashing.crashAfterWrites(writes);
      await replica.createList('House').catch(() => undefined);

      const restarted = await Replica.open({ store: crashing.inner, transport: offline(), userId: alice, deviceId: 'phone' });
      const created = [...restarted.state().lists.values()].filter((l) => l.id !== 'inbox' && l.id !== 'shed');
      expect(created.map((l) => l.title)).toEqual(writes === 0 ? [] : ['House']);
    });
  });

  describe('an edit is stored before it is shown', () => {
    /** A MemoryStore whose `putPending` waits until `release` is called, once gated. */
    function gatedStore(): {
      store: MemoryStore;
      started: () => number;
      failNext(): void;
      /** Holds writes back; `afterWriting` writes first and holds back only the reply. */
      gate(afterWriting?: boolean): void;
      /** Holds back only the next write. */
      gateNext(): void;
      release(): void;
    } {
      const store = new MemoryStore();
      const put = store.putPending.bind(store);
      let waiting: Promise<void> | null = null;
      let open = (): void => undefined;
      let started = 0;
      let failing = false;
      let late = false;
      let once = false;
      store.putPending = async (ops) => {
        started += 1;
        if (once) {
          once = false;
          const held = waiting;
          waiting = null;
          if (held !== null) await held;
          return put(ops);
        }
        const fail = failing;
        failing = false;
        if (late) {
          await put(ops);
          if (waiting !== null) await waiting;
          return;
        }
        if (waiting !== null) await waiting;
        if (fail) throw new Error('store-full');
        return put(ops);
      };
      return {
        store,
        started: () => started,
        failNext() {
          failing = true;
        },
        gateNext() {
          this.gate();
          once = true;
        },
        gate(afterWriting = false) {
          late = afterWriting;
          waiting = new Promise((resolve) => {
            open = resolve;
          });
        },
        release() {
          waiting = null;
          open();
        },
      };
    }

    test('an edit appears only once it is stored', async () => {
      const gated = gatedStore();
      const { replica, net } = await device(world(), { store: gated.store });
      net.use(offline());
      const changes = vi.fn();
      replica.onChange(changes);

      gated.gate();
      const creating = replica.createTask('inbox', 'Buy milk');
      await Promise.resolve();
      expect(titles(replica)).not.toContain('Buy milk');
      expect(changes).not.toHaveBeenCalled();

      gated.release();
      await creating;
      expect(titles(replica)).toContain('Buy milk');
      expect(changes).toHaveBeenCalled();
    });

    test('an edit that fails to store is not shown', async () => {
      const crashing = crashingStore();
      const { replica, net } = await device(world(), { store: crashing.store });
      net.use(offline());

      crashing.crashAt('putPending');
      await expect(replica.createTask('inbox', 'Buy milk')).rejects.toThrow('store-crashed');

      expect(titles(replica)).not.toContain('Buy milk');
      expect(replica.pending()).toEqual([]);
    });

    test('edits made together all start storing at once, as when the page goes away', async () => {
      const gated = gatedStore();
      const { replica } = await device(world(), { store: gated.store });
      const before = gated.started();

      gated.gate();
      const title = replica.setTaskField('paint', 'title', 'Buy blue paint');
      const notes = replica.setTaskField('paint', 'notes', 'Two tins');
      expect(gated.started() - before).toBe(2);

      gated.release();
      await Promise.all([title, notes]);
      expect(replica.state().tasks.get('paint')).toMatchObject({ title: 'Buy blue paint', notes: 'Two tins' });
    });

    test('an edit made while another is being stored is checked against it', async () => {
      const gated = gatedStore();
      const { replica } = await device(world(), { store: gated.store });

      gated.gate();
      const first = replica.addLink('paint', 'fence');
      const second = replica.addLink('fence', 'paint');
      gated.release();

      expect((await first).ok).toBe(true);
      expect(await second).toEqual({ ok: false, rejection: { code: 'cycle', prerequisiteId: 'fence', postrequisiteId: 'paint' } });
    });

    test('an edit checked against one that then fails to store is not kept', async () => {
      const gated = gatedStore();
      let n = 0;
      const { replica, store, net } = await device(world(), { store: gated.store, newId: () => `id-${String((n += 1))}` });
      net.use(offline());

      gated.gate();
      gated.failNext();
      const creating = replica.createTask('inbox', 'Milk');
      const milk = `id-${String(n - 3)}`; // The task's ID comes before its two operations' IDs and their action's.
      const renaming = replica.setTaskField(milk, 'title', 'Oat milk');
      gated.release();

      await expect(creating).rejects.toThrow('store-full');
      await expect(renaming).rejects.toThrow('store-full');
      expect(titles(replica)).not.toContain('Oat milk');
      expect(replica.pending()).toEqual([]);
      expect((await store.load())?.pending).toEqual([]);
    });

    test('a revoke while an edit is being stored drops the edit', async () => {
      const gated = gatedStore();
      const { replica, net } = await device(world(), { store: gated.store });

      gated.gate(true);
      const creating = replica.createTask('inbox', 'Buy milk');
      net.use(failing(new SessionError('session-revoked')));
      await replica.sync();
      gated.release();
      await creating.catch(() => undefined);

      expect(replica.status()).toBe('revoked');
      expect(replica.pending()).toEqual([]);
      expect(titles(replica)).not.toContain('Buy milk');
    });

    test('a link edit still being stored when its link is folded follows the fold', async () => {
      const server = world();
      const gated = gatedStore();
      const { replica } = await device(server, { store: gated.store });
      server.seed(createLink('L0', 'paint', 'fence', at(10, 'b'), bob));
      const added = await replica.addLink('paint', 'fence');
      if (!added.ok) throw new Error('expected ok');
      server.reject = (op) =>
        op.record.id !== added.id
          ? undefined
          : op.meta?.kind === 'createLink'
            ? { code: 'duplicate-link', existingLinkId: 'L0' }
            : { code: 'not-found' };

      gated.gateNext();
      const editing = replica.setLinkField(added.id, 'reason', 'Need color');
      const syncing = replica.sync();
      for (let i = 0; i < 50 && replica.state().links.has(added.id); i++) await Promise.resolve();
      expect(replica.state().links.has(added.id)).toBe(false); // Folded while the edit stores.
      gated.release();
      await editing;
      await syncing;
      await replica.sync();

      expect(replica.state().links.get('L0')?.reason).toBe('Need color');
      expect(replica.pending()).toEqual([]);
      expect(replica.rejected()).toEqual([]);
    });
  });

  describe('crash during a link fold', () => {
    test.each<Mutation>(['putPending', 'removePending'])('a crash at %s loses no link edit', async (method) => {
      const server = world();
      const crashing = crashingStore();
      const { replica } = await device(server, { store: crashing.store });
      server.seed(
        createLink('L0', 'paint', 'fence', at(10, 'b'), bob),
        setField('link', 'L0', 'reason', 'Old reason', at(11, 'b'), bob),
      );
      const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      server.reject = (op) =>
        op.record.id !== added.id
          ? undefined
          : op.meta?.kind === 'createLink'
            ? { code: 'duplicate-link', existingLinkId: 'L0' }
            : { code: 'not-found' };

      crashing.crashAt(method);
      await expect(replica.sync()).rejects.toThrow('store-crashed');

      const stored = (await crashing.inner.load())?.pending ?? [];
      expect(stored.some((op) => op.content?.value === 'Need color')).toBe(true);
      const restarted = await Replica.open({ store: crashing.inner, transport: server.transport(alice), userId: alice, deviceId: 'phone' });
      await restarted.sync();
      expect(restarted.state().links.get('L0')?.reason).toBe('Need color');
      expect(restarted.pending()).toEqual([]);
    });
  });

  describe('subtasks', () => {
    /** Alice's world, plus "Oil hinges" in bob's Shed, which she can only view. */
    function withShedTask(): FakeServer {
      const server = world();
      server.seed(createTask('oil', 'shed', at(9, 'b'), bob), setField('task', 'oil', 'title', 'Oil hinges', at(10, 'b'), bob));
      return server;
    }
    const subtaskTitles = (replica: Replica, taskId: string): string[] =>
      orderSubtasks([...replica.state().subtasks.values()].filter((s) => s.taskId === taskId)).map((s) => s.title);
    const added = async (replica: Replica, taskId: string, title: string): Promise<string> => {
      const result = await replica.addSubtask(taskId, title);
      if (!result.ok) throw new Error(`addSubtask failed: ${JSON.stringify(result.errors)}`);
      return result.id;
    };

    test('addSubtask adds each one at the end, trimmed and unchecked', async () => {
      const { replica } = await device(world());
      await added(replica, 'paint', ' Toothbrush ');
      const charger = await added(replica, 'paint', 'Charger');
      expect(subtaskTitles(replica, 'paint')).toEqual(['Toothbrush', 'Charger']);
      expect(replica.state().subtasks.get(charger)).toMatchObject({ taskId: 'paint', checked: false });
    });

    test('addSubtask validates the title', async () => {
      const { replica } = await device(world());
      expect(await replica.addSubtask('paint', '   ')).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
      expect(replica.pending()).toEqual([]);
    });

    test("a user who can only view the task can't add, change, move or remove its subtasks", async () => {
      const server = withShedTask();
      server.seed(
        createSubtask('s1', 'oil', at(11, 'b'), bob),
        setField('subtask', 's1', 'title', 'Find oil', at(12, 'b'), bob),
        setField('subtask', 's1', 'position', 'a0', at(12, 'b'), bob),
        createSubtask('s2', 'oil', at(13, 'b'), bob),
        setField('subtask', 's2', 'position', 'a1', at(14, 'b'), bob),
      );
      const { replica } = await device(server);
      expect(await replica.addSubtask('oil', 'Rag')).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
      const refused = { ok: false, errors: [{ field: 'subtaskId', code: 'forbidden' }] };
      expect(await replica.setSubtaskField('s1', 'checked', true)).toEqual(refused);
      expect(await replica.setSubtaskField('s1', 'title', 'Buy oil')).toEqual(refused);
      expect(await replica.moveSubtask('s2', 0)).toEqual(refused);
      expect(await replica.removeSubtask('s1')).toEqual(refused);
      expect(replica.pending()).toEqual([]);
      expect(subtaskTitles(replica, 'oil')).toEqual(['Find oil', '']);
    });

    test('an unknown subtask is forbidden', async () => {
      const { replica } = await device(world());
      expect(await replica.setSubtaskField('ghost', 'checked', true)).toEqual({ ok: false, errors: [{ field: 'subtaskId', code: 'forbidden' }] });
    });

    test('setSubtaskField checks, renames and validates', async () => {
      const { replica } = await device(world());
      const id = await added(replica, 'paint', 'Charger');
      expect(await replica.setSubtaskField(id, 'checked', true)).toEqual({ ok: true, value: undefined });
      expect(await replica.setSubtaskField(id, 'title', ' Phone charger ')).toEqual({ ok: true, value: undefined });
      expect(replica.state().subtasks.get(id)).toMatchObject({ title: 'Phone charger', checked: true });
      expect(await replica.setSubtaskField(id, 'title', '')).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
      expect(await replica.setSubtaskField(id, 'checked', 'yes')).toEqual({ ok: false, errors: [{ field: 'checked', code: 'invalid' }] });
    });

    test('moveSubtask moves it to the index; a move to where it is changes nothing', async () => {
      const { replica } = await device(world());
      await added(replica, 'paint', 'Toothbrush');
      const charger = await added(replica, 'paint', 'Charger');
      await added(replica, 'paint', 'Socks');
      expect(await replica.moveSubtask(charger, 0)).toEqual({ ok: true, value: undefined });
      expect(subtaskTitles(replica, 'paint')).toEqual(['Charger', 'Toothbrush', 'Socks']);
      const pending = replica.pending().length;
      expect(await replica.moveSubtask(charger, 0)).toEqual({ ok: true, value: undefined });
      expect(replica.pending()).toHaveLength(pending);
    });

    test('moveSubtask between two subtasks with equal positions re-keys a neighbour first', async () => {
      const server = world();
      server.seed(
        createSubtask('s1', 'paint', at(11), alice),
        setField('subtask', 's1', 'title', 'Toothbrush', at(12), alice),
        setField('subtask', 's1', 'position', 'a0', at(12), alice),
        createSubtask('s2', 'paint', at(13, 'b'), alice),
        setField('subtask', 's2', 'title', 'Charger', at(14, 'b'), alice),
        setField('subtask', 's2', 'position', 'a0', at(14, 'b'), alice),
      );
      const { replica } = await device(server);
      const socks = await added(replica, 'paint', 'Socks');
      expect(await replica.moveSubtask(socks, 1)).toEqual({ ok: true, value: undefined });
      expect(subtaskTitles(replica, 'paint')).toEqual(['Toothbrush', 'Socks', 'Charger']);
    });

    test('removeSubtask removes it from state and keeps it in the history', async () => {
      const { replica } = await device(world());
      const id = await added(replica, 'paint', 'Charger');
      expect(await replica.removeSubtask(id)).toEqual({ ok: true, value: undefined });
      expect(replica.state().subtasks.has(id)).toBe(false);
      expect(replica.history('paint').filter((e) => e.recordType === 'subtask').map((e) => ('kind' in e.change ? e.change.kind : e.change.field))).toEqual([
        'createSubtask',
        'title',
        'position',
        'removeSubtask',
      ]);
    });

    test('convertSubtask says which task it became, then removes it, as one action', async () => {
      const { replica } = await device(world());
      const id = await added(replica, 'paint', 'Charger');
      const taskId = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
      expect(await replica.convertSubtask(id, taskId)).toEqual({ ok: true, value: undefined });
      expect(replica.state().subtasks.has(id)).toBe(false);
      const [converted, removed] = replica.pending().slice(-2);
      expect(converted).toMatchObject({ record: { type: 'subtask', id }, content: { field: 'convertedTo', value: taskId, replaces: null } });
      expect(removed).toMatchObject({ record: { type: 'subtask', id }, meta: { kind: 'removeSubtask' }, action: converted?.action });
    });

    test('convertSubtask is refused for an unknown subtask, and for something that is no task ID', async () => {
      const { replica } = await device(world());
      const id = await added(replica, 'paint', 'Charger');
      const before = replica.pending().length;
      expect(await replica.convertSubtask('ghost', '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b')).toEqual({ ok: false, errors: [{ field: 'subtaskId', code: 'forbidden' }] });
      expect(await replica.convertSubtask(id, 'paint')).toEqual({ ok: false, errors: [{ field: 'convertedTo', code: 'invalid' }] });
      expect(replica.pending()).toHaveLength(before);
    });

    test("subtask changes join the action's held group", async () => {
      const { replica } = await device(world());
      const action = replica.newAction();
      const result = await replica.addSubtask('paint', 'Charger', { action });
      expect(result.ok).toBe(true);
      expect(replica.heldAction()).toBe(action);
      expect(replica.pending()).toEqual([]);
      await replica.undoHeld();
      expect(replica.state().subtasks.size).toBe(0);
    });

    test('forgetting the task drops its subtasks and their history', async () => {
      const server = world();
      const { replica } = await device(server);
      await added(replica, 'paint', 'Charger');
      await replica.sync();
      server.forget({ type: 'task', id: 'paint' });
      await replica.sync();
      expect(replica.state().subtasks.size).toBe(0);
      expect(replica.history('paint')).toEqual([]);
    });
  });

  describe('tags', () => {
    const ok = { ok: true, value: undefined };
    const refused = (field: string, code = 'forbidden') => ({ ok: false, errors: [{ field, code }] });
    /** Alice's world, plus "Oil hinges" in bob's Shed, which she can only view. */
    function withShedTask(): FakeServer {
      const server = world();
      server.seed(createTask('oil', 'shed', at(9, 'b'), bob), setField('task', 'oil', 'title', 'Oil hinges', at(10, 'b'), bob));
      return server;
    }
    const tagsOf = (replica: Replica, taskId: string): string[] => [...tagIdsOf(replica.state(), taskId)];
    const metaOf = (ops: Operation[]) => ops.map((op) => op.meta?.kind ?? op.content?.field);

    test('createTag makes a tag of the user, with only the fields given', async () => {
      const { replica } = await device(world());
      const phone = unwrap(await replica.createTag({ title: ' Phone ' }));
      expect(replica.state().tags.get(phone)).toMatchObject({ ownerId: alice, title: 'Phone', color: '', icon: '' });
      expect(metaOf(replica.pending())).toEqual(['createTag', 'title']);
      const garden = unwrap(await replica.createTag({ title: 'Garden', color: '#66BB6A', icon: 'flower' }));
      expect(replica.state().tags.get(garden)).toMatchObject({ title: 'Garden', color: '#66bb6a', icon: 'flower' });
      const made = replica.pending().slice(2);
      expect(metaOf(made)).toEqual(['createTag', 'title', 'color', 'icon']);
      expect(new Set(made.map((op) => op.action)).size).toBe(1);
    });

    test('a task and a tag made with IDs chosen beforehand can be used before either is stored', async () => {
      const { replica } = await device(world());
      const listId = unwrap(await replica.createList('House'));
      const before = replica.pending().length;
      const [taskId, tagId] = [newId(), newId()];

      const results = await Promise.all([
        replica.createTask(listId, 'Mow lawn', '', { id: taskId }),
        replica.createTag({ title: 'Garden' }, { id: tagId }),
        replica.addTag(taskId, tagId),
      ]);

      expect(results).toEqual([{ ok: true, value: taskId }, { ok: true, value: tagId }, { ok: true, value: undefined }]);
      expect(metaOf(replica.pending().slice(before))).toEqual(['createTask', 'title', 'createTag', 'title', 'createTagging']);
      expect([...tagIdsOf(replica.state(), taskId)]).toEqual([tagId]);
    });

    test('a task can go in a list made with an ID chosen beforehand, before the list is stored', async () => {
      const { replica } = await device(world());
      const before = replica.pending().length;
      const [listId, taskId] = [newId(), newId()];

      const results = await Promise.all([
        replica.createList('Garage', { id: listId }),
        replica.createTask(listId, 'Sweep floor', '', { id: taskId }),
      ]);

      expect(results).toEqual([{ ok: true, value: listId }, { ok: true, value: taskId }]);
      expect(metaOf(replica.pending().slice(before))).toEqual(['createList', 'title', 'createTask', 'title']);
      expect(replica.state().tasks.get(taskId)?.listId).toBe(listId);
    });

    test('createTag names every field that is wrong, and makes nothing', async () => {
      const { replica } = await device(world());
      expect(await replica.createTag({ title: '  ', color: 'red', icon: 'rocket' })).toEqual({
        ok: false,
        errors: [
          { field: 'title', code: 'required' },
          { field: 'color', code: 'invalid' },
          { field: 'icon', code: 'invalid' },
        ],
      });
      expect(replica.pending()).toEqual([]);
    });

    test('setTagField renames and restyles a tag, and validates', async () => {
      const { replica } = await device(world());
      const id = unwrap(await replica.createTag({ title: 'Phone' }));
      expect(await replica.setTagField(id, 'title', ' Calls ')).toEqual(ok);
      expect(await replica.setTagField(id, 'color', '#EF5350')).toEqual(ok);
      expect(await replica.setTagField(id, 'icon', 'bell')).toEqual(ok);
      expect(replica.state().tags.get(id)).toMatchObject({ title: 'Calls', color: '#ef5350', icon: 'bell' });
      expect(await replica.setTagField(id, 'title', '')).toEqual(refused('title', 'required'));
      expect(await replica.setTagField(id, 'color', 'red')).toEqual(refused('color', 'invalid'));
    });

    test('addTag tags a task; on one that has the tag it does nothing', async () => {
      const { replica } = await device(world());
      const phone = unwrap(await replica.createTag({ title: 'Phone' }));
      expect(await replica.addTag('paint', phone)).toEqual(ok);
      expect(tagsOf(replica, 'paint')).toEqual([phone]);
      expect(replica.pending().at(-1)?.meta).toEqual({ kind: 'createTagging', taskId: 'paint', tagId: phone });
      const before = replica.pending().length;
      expect(await replica.addTag('paint', phone)).toEqual(ok);
      expect(replica.pending()).toHaveLength(before);
    });

    test('removeTag removes every tagging of the pair, as one action, and nothing else', async () => {
      const server = world();
      server.seed(
        createTag('phone', at(9), alice),
        createTag('garden', at(9), alice),
        createTagging('g1', 'paint', 'phone', at(10), alice),
        createTagging('g2', 'paint', 'phone', at(10, 'b'), alice),
        createTagging('g3', 'fence', 'phone', at(11), alice),
        createTagging('g4', 'paint', 'garden', at(11), alice),
      );
      const { replica } = await device(server);
      expect(await replica.removeTag('paint', 'phone')).toEqual(ok);
      expect(replica.pending().map((op) => [op.record, op.meta])).toEqual([
        [{ type: 'tagging', id: 'g1' }, { kind: 'removeTagging' }],
        [{ type: 'tagging', id: 'g2' }, { kind: 'removeTagging' }],
      ]);
      expect(new Set(replica.pending().map((op) => op.action)).size).toBe(1);
      expect(tagsOf(replica, 'paint')).toEqual(['garden']);
      expect(tagsOf(replica, 'fence')).toEqual(['phone']);
      expect(await replica.removeTag('paint', 'phone')).toEqual(ok);
      expect(replica.pending()).toHaveLength(2);
    });

    test('deleteTag removes the tag everywhere and keeps its title for history', async () => {
      const { replica } = await device(world());
      const phone = unwrap(await replica.createTag({ title: 'Phone' }));
      await replica.addTag('paint', phone);
      expect(await replica.deleteTag(phone)).toEqual(ok);
      expect(replica.state().tags.size + replica.state().taggings.size).toBe(0);
      expect(replica.state().deletedTagTitles.get(phone)).toBe('Phone');
      expect(replica.history('paint').at(-1)).toMatchObject({ recordType: 'tag', recordId: phone, change: { kind: 'deleteTag' } });
      expect(await replica.deleteTag(phone)).toEqual(refused('tagId'));
    });

    test("a tag that isn't the user's is refused exactly as one that never existed", async () => {
      const server = world();
      // The server never sends another user's tag: even if it did, nothing may say it's there.
      server.seed(createTag('bobs', at(9, 'b'), bob), createTagging('g1', 'paint', 'bobs', at(10, 'b'), bob));
      const { replica } = await device(server);
      for (const tagId of ['bobs', 'ghost']) {
        expect(await replica.addTag('paint', tagId)).toEqual(refused('tagId'));
        expect(await replica.removeTag('paint', tagId)).toEqual(refused('tagId'));
        expect(await replica.setTagField(tagId, 'title', 'Mine')).toEqual(refused('tagId'));
        expect(await replica.setTagField(tagId, 'title', '')).toEqual(refused('tagId'));
        expect(await replica.deleteTag(tagId)).toEqual(refused('tagId'));
      }
      expect(replica.pending()).toEqual([]);
    });

    test("a task the user can't edit, or one in the Trash, can't be tagged or untagged", async () => {
      const server = withShedTask();
      server.seed(createTag('phone', at(11), alice), createTagging('g1', 'fence', 'phone', at(12), alice), trash('task', 'fence', at(13), alice));
      const { replica } = await device(server);
      for (const taskId of ['oil', 'ghost']) {
        expect(await replica.addTag(taskId, 'phone')).toEqual(refused('taskId'));
        expect(await replica.removeTag(taskId, 'phone')).toEqual(refused('taskId'));
      }
      expect(await replica.addTag('fence', 'phone')).toEqual(refused('taskId', 'invalid'));
      expect(await replica.removeTag('fence', 'phone')).toEqual(refused('taskId', 'invalid'));
      expect(replica.pending()).toEqual([]);
    });

    test('a tag created and added in one held action is undone as one', async () => {
      const { replica } = await device(world());
      const action = replica.newAction();
      const phone = unwrap(await replica.createTag({ title: 'Phone' }, { action }));
      expect(await replica.addTag('paint', phone, { action })).toEqual(ok);
      expect(replica.heldAction()).toBe(action);
      expect(tagsOf(replica, 'paint')).toEqual([phone]);
      await replica.undoHeld();
      expect(replica.state().tags.size + replica.state().taggings.size).toBe(0);
      expect(replica.pending()).toEqual([]);
    });

    test("removing a tag or a tagging that is already gone is dropped, not listed under couldn't sync", async () => {
      const server = world();
      server.seed(createTag('phone', at(9), alice), createTag('garden', at(9), alice), createTagging('g1', 'paint', 'phone', at(10), alice));
      const { replica, store } = await device(server);
      server.reject = () => ({ code: 'not-found' });
      await replica.removeTag('paint', 'phone');
      await replica.deleteTag('garden');
      await replica.sync();
      expect(replica.pending()).toEqual([]);
      expect(replica.rejected()).toEqual([]);
      expect((await store.load())?.rejected).toEqual([]);
    });

    test('a removal refused for another reason is listed with the title of its task', async () => {
      const server = world();
      server.seed(createTag('phone', at(9), alice), createTagging('g1', 'paint', 'phone', at(10), alice));
      const { replica } = await device(server);
      server.reject = () => ({ code: 'forbidden' });
      await replica.removeTag('paint', 'phone');
      await replica.sync();
      expect(replica.rejected()).toMatchObject([{ code: 'forbidden', title: 'Buy paint', op: { record: { type: 'tagging', id: 'g1' }, meta: { kind: 'removeTagging' } } }]);
    });

    test('a refused createTagging is listed with the title of its task, even once its tag is known to be deleted', async () => {
      const server = world();
      server.seed(createTag('phone', at(9), alice));
      const { replica, net } = await device(server);
      server.reject = (op) => (op.meta?.kind === 'createTagging' ? { code: 'not-found' } : undefined);
      await replica.addTag('paint', 'phone');
      await replica.sync();
      expect(replica.rejected()).toMatchObject([{ code: 'not-found', title: 'Buy paint', op: { meta: { kind: 'createTagging' } } }]);

      // Pulled, but not pushed: the tag's deletion arrives before the tagging is refused.
      const online = server.transport(alice);
      net.use({ ...online, push: () => Promise.resolve([]) });
      await replica.addTag('fence', 'phone');
      server.seed(deleteTag('phone', at(T0 * 1.1, 'b'), alice));
      await replica.sync();
      expect(replica.state().taggings.size).toBe(0);
      net.use(online);
      await replica.sync();
      expect(replica.rejected().map((r) => r.title)).toEqual(['Buy paint', 'Paint fence']);
    });

    test('forgetting or purging a task drops its taggings and keeps the tag', async () => {
      const server = world();
      const { replica, store } = await device(server);
      const phone = unwrap(await replica.createTag({ title: 'Phone' }));
      await replica.addTag('paint', phone);
      await replica.addTag('fence', phone);
      await replica.removeTag('fence', phone);
      await replica.sync();
      server.forget({ type: 'task', id: 'paint' });
      server.purge({ type: 'task', id: 'fence' });
      await replica.sync();
      expect(replica.state().tags.get(phone)?.title).toBe('Phone');
      expect(replica.state().taggings.size).toBe(0);
      expect((await store.load())?.confirmed.some((op) => op.record.type === 'tagging')).toBe(false);
    });
  });

  describe('recurring tasks', () => {
    // Monday 21 December 2026, 09:00 in Paris.
    const ctx = { now: Temporal.Instant.from('2026-12-21T08:00:00Z'), timeZone: 'Europe/Paris' };
    const everyMonday: Recurrence = { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2026-12-21' };
    /** The rule as an operation carries it. */
    const everyMondayJson = everyMonday as unknown as JsonValue;

    /** "Buy paint" recurring every Monday from today, with "Wash" checked and "Fold" not. */
    async function recurring() {
      const { replica, net } = await device(world());
      unwrap(await replica.setTaskField('paint', 'schedule', '2026-12-21'));
      unwrap(await replica.setRecurrence('paint', everyMonday, ctx));
      const wash = await replica.addSubtask('paint', 'Wash');
      const fold = await replica.addSubtask('paint', 'Fold');
      if (!wash.ok || !fold.ok) throw new Error('addSubtask failed');
      unwrap(await replica.setSubtaskField(wash.id, 'checked', true));
      return { replica, net, wash: wash.id, fold: fold.id };
    }

    test('setRecurrence writes the rule, the schedule and the occurrence', async () => {
      const { replica } = await device(world());
      expect(await replica.setRecurrence('paint', everyMonday, ctx)).toEqual({ ok: true, value: undefined });
      expect(replica.state().tasks.get('paint')).toMatchObject({ recurrence: everyMonday, schedule: '2026-12-21', occurrence: '2026-12-21' });
      expect(await replica.setRecurrence('paint', null, ctx)).toEqual({ ok: true, value: undefined });
      expect(replica.state().tasks.get('paint')).toMatchObject({ recurrence: null, schedule: '2026-12-21' });
    });

    test('setRecurrence with a start writes that occurrence as the schedule', async () => {
      const { replica } = await device(world());
      unwrap(await replica.setTaskField('paint', 'schedule', '2026-12-21'));
      // "every monday starting jan 11": the typed start, not the current schedule.
      expect(await replica.setRecurrence('paint', everyMonday, ctx, { start: '2027-01-11' })).toEqual({ ok: true, value: undefined });
      expect(replica.state().tasks.get('paint')).toMatchObject({ recurrence: everyMonday, schedule: '2027-01-11', occurrence: '2027-01-11' });
    });

    test('setRecurrence takes a timed start at the rule time, a skipped time moved later included', async () => {
      const { replica } = await device(world());
      const atNine: Recurrence = { ...everyMonday, time: '09:00' };
      expect(await replica.setRecurrence('paint', atNine, ctx, { start: '2027-01-11T09:00+01:00[Europe/Paris]' })).toEqual({ ok: true, value: undefined });
      // 02:30 doesn't exist in Paris on Sunday 28 March 2027: the slot is 03:30, as firstOccurrence writes it.
      const sundayAtTwoThirty: Recurrence = { kind: 'fixed', unit: 'week', every: 1, weekdays: ['sun'], time: '02:30', anchor: '2027-03-28' };
      expect(await replica.setRecurrence('paint', sundayAtTwoThirty, ctx, { start: '2027-03-28T03:30+02:00[Europe/Paris]' })).toEqual({ ok: true, value: undefined });
    });

    test('setRecurrence refuses a start that is not one of the rule occurrences', async () => {
      const { replica } = await device(world());
      const pending = replica.pending().length;
      const refused = { ok: false, errors: [{ field: 'schedule', code: 'invalid' }] };
      // A Tuesday, for a rule on Mondays.
      expect(await replica.setRecurrence('paint', everyMonday, ctx, { start: '2027-01-12' })).toEqual(refused);
      // A time, for a date-only rule.
      expect(await replica.setRecurrence('paint', everyMonday, ctx, { start: '2027-01-11T09:00+01:00[Europe/Paris]' })).toEqual(refused);
      expect(await replica.setRecurrence('paint', everyMonday, ctx, { start: 'soon' })).toEqual(refused);
      // A time other than the rule's.
      const atNine: Recurrence = { ...everyMonday, time: '09:00' };
      expect(await replica.setRecurrence('paint', atNine, ctx, { start: '2027-01-11T10:00+01:00[Europe/Paris]' })).toEqual(refused);
      expect(replica.pending()).toHaveLength(pending);
    });

    test('setRecurrence validates the rule', async () => {
      const { replica } = await device(world());
      expect(await replica.setRecurrence('paint', { ...everyMonday, every: 0 }, ctx)).toEqual({ ok: false, errors: [{ field: 'recurrence', code: 'invalid' }] });
      expect(replica.pending()).toEqual([]);
    });

    test('completeOccurrence writes the schedule, occurrence, outcome and subtasks in one held action', async () => {
      const { replica, wash, fold } = await recurring();
      const action = replica.newAction();
      const pending = replica.pending().length;
      expect(await replica.completeOccurrence('paint', 'completed', ctx, { action })).toEqual({ ok: true, value: '2026-12-28' });
      expect(replica.heldAction()).toBe(action);
      expect(replica.pending()).toHaveLength(pending);
      expect(replica.state().tasks.get('paint')).toMatchObject({
        schedule: '2026-12-28',
        occurrence: '2026-12-28',
        completedAt: null,
        outcome: { result: 'completed', occurrence: '2026-12-21', at: '2026-12-21T08:00:00Z' },
      });
      expect(replica.state().subtasks.get(wash)?.checked).toBe(false);
      // Only checked subtasks are written.
      const fields = replica.history('paint').slice(-4).map((e) => ('field' in e.change ? `${e.recordType}.${e.change.field}` : ''));
      expect(fields.sort()).toEqual(['subtask.checked', 'task.occurrence', 'task.outcome', 'task.schedule']);
      expect(replica.history('paint').some((e) => e.recordId === fold && 'field' in e.change && e.change.field === 'checked')).toBe(false);
      await replica.undoHeld();
      expect(replica.state().tasks.get('paint')).toMatchObject({ schedule: '2026-12-21', occurrence: '2026-12-21', outcome: null });
      expect(replica.state().subtasks.get(wash)?.checked).toBe(true);
    });

    test('skipping records a skipped outcome', async () => {
      const { replica } = await recurring();
      expect(await replica.completeOccurrence('paint', 'skipped', ctx)).toEqual({ ok: true, value: '2026-12-28' });
      expect(replica.state().tasks.get('paint')?.outcome).toMatchObject({ result: 'skipped', occurrence: '2026-12-21' });
    });

    test('the outcome falls back to the schedule when the task has no occurrence', async () => {
      const server = world();
      server.seed(
        setField('task', 'paint', 'schedule', '2026-12-21', at(11), alice),
        setField('task', 'paint', 'recurrence', everyMondayJson, at(12), alice),
      );
      const { replica } = await device(server);
      unwrap(await replica.completeOccurrence('paint', 'completed', ctx));
      expect(replica.state().tasks.get('paint')?.outcome?.occurrence).toBe('2026-12-21');
    });

    test('completeOccurrence and completeForever on a task that does not recur are invalid', async () => {
      const { replica } = await device(world());
      const refused = { ok: false, errors: [{ field: 'taskId', code: 'invalid' }] };
      expect(await replica.completeOccurrence('paint', 'completed', ctx)).toEqual(refused);
      // A rule without a schedule doesn't recur.
      unwrap(await replica.setRecurrence('paint', everyMonday, ctx));
      unwrap(await replica.setTaskField('paint', 'schedule', null));
      expect(await replica.completeOccurrence('paint', 'skipped', ctx)).toEqual(refused);
      expect(await replica.completeForever('paint', ctx)).toEqual(refused);
    });

    test('completeForever completes the task and keeps the rule', async () => {
      const { replica } = await recurring();
      expect(await replica.completeForever('paint', ctx)).toEqual({ ok: true, value: undefined });
      expect(replica.state().tasks.get('paint')).toMatchObject({
        completedAt: '2026-12-21T08:00:00Z',
        recurrence: everyMonday,
        schedule: '2026-12-21',
        outcome: { result: 'completedForever', occurrence: '2026-12-21', at: '2026-12-21T08:00:00Z' },
      });
    });

    test('a task completed forever is neither completed, skipped nor completed forever again', async () => {
      const { replica } = await recurring();
      unwrap(await replica.completeForever('paint', ctx));
      const pending = replica.pending().length;
      const refused = { ok: false, errors: [{ field: 'taskId', code: 'invalid' }] };
      expect(await replica.completeOccurrence('paint', 'completed', ctx)).toEqual(refused);
      expect(await replica.completeOccurrence('paint', 'skipped', ctx)).toEqual(refused);
      expect(await replica.completeForever('paint', ctx)).toEqual(refused);
      expect(replica.pending()).toHaveLength(pending);
      expect(replica.state().tasks.get('paint')).toMatchObject({ schedule: '2026-12-21', outcome: { result: 'completedForever' } });
    });

    test('a user who can only view the task gets forbidden', async () => {
      const server = world();
      server.seed(
        createTask('oil', 'shed', at(9, 'b'), bob),
        setField('task', 'oil', 'schedule', '2026-12-21', at(10, 'b'), bob),
        setField('task', 'oil', 'recurrence', everyMondayJson, at(11, 'b'), bob),
      );
      const { replica } = await device(server);
      const refused = { ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] };
      expect(await replica.completeOccurrence('oil', 'completed', ctx)).toEqual(refused);
      expect(await replica.completeForever('oil', ctx)).toEqual(refused);
      expect(await replica.setRecurrence('oil', null, ctx)).toEqual(refused);
      expect(replica.pending()).toEqual([]);
    });

    test('setRecurrence on a linked task is refused; a trashed link does not count', async () => {
      const server = world();
      server.seed(createTask('shelf', 'inbox', at(9), alice), createLink('l1', 'paint', 'fence', at(10), alice), createLink('l2', 'shelf', 'fence', at(11), alice), trash('task', 'fence', at(12), alice));
      const { replica } = await device(server);
      const linked = { ok: false, errors: [{ field: 'recurrence', code: 'linked' }] };
      // "fence" is in the Trash, so its links aren't live.
      expect(await replica.setRecurrence('paint', everyMonday, ctx)).toEqual({ ok: true, value: undefined });
      unwrap(await replica.restoreTask('fence'));
      expect(await replica.setRecurrence('shelf', everyMonday, ctx)).toEqual(linked);
      expect(replica.state().tasks.get('shelf')?.recurrence).toBeNull();
      // Clearing a rule is never refused.
      expect(await replica.setRecurrence('paint', null, ctx)).toEqual({ ok: true, value: undefined });
    });

    test('a link to a task the user cannot see does not count against a repeat', async () => {
      const server = world();
      server.seed(createList('private', at(9, 'b'), bob), createTask('secret', 'private', at(10, 'b'), bob), createLink('l1', 'secret', 'paint', at(11, 'b'), bob));
      const { replica } = await device(server);
      expect(await replica.setRecurrence('paint', everyMonday, ctx)).toEqual({ ok: true, value: undefined });
    });

    test("a recurring task's merged links count for cycles, so Stop repeating can't close a loop", async () => {
      const server = world();
      // fence → paint → shelf, linked while "paint" repeated (merged changes).
      server.seed(
        createTask('shelf', 'inbox', at(9), alice),
        createLink('l1', 'fence', 'paint', at(10), alice),
        createLink('l2', 'paint', 'shelf', at(11), alice),
        setField('task', 'paint', 'schedule', '2026-12-21', at(12), alice),
        setField('task', 'paint', 'recurrence', everyMondayJson, at(13), alice),
      );
      const { replica } = await device(server);
      expect(replica.state().tasks.get('paint')?.recurrence).toEqual(everyMonday);
      expect(await replica.addLink('shelf', 'fence')).toEqual({ ok: false, rejection: { code: 'cycle', prerequisiteId: 'shelf', postrequisiteId: 'fence' } });
    });

    test('a link with a recurring end is refused, before a cycle', async () => {
      const { replica } = await recurring();
      expect(await replica.addLink('fence', 'paint')).toEqual({ ok: false, rejection: { code: 'recurring', taskId: 'paint' } });
      expect(await replica.addLink('paint', 'fence')).toEqual({ ok: false, rejection: { code: 'recurring', taskId: 'paint' } });
    });

    test('clearing the schedule clears the rule in the same edit', async () => {
      const { replica } = await recurring();
      const action = replica.newAction();
      unwrap(await replica.setTaskField('paint', 'schedule', null, { action }));
      expect(replica.state().tasks.get('paint')).toMatchObject({ schedule: null, recurrence: null });
      await replica.undoHeld();
      expect(replica.state().tasks.get('paint')).toMatchObject({ schedule: '2026-12-21', recurrence: everyMonday });
      // Rescheduling to another date keeps the rule.
      unwrap(await replica.setTaskField('paint', 'schedule', '2026-12-22'));
      expect(replica.state().tasks.get('paint')?.recurrence).toEqual(everyMonday);
    });

    test('a malformed rule from the feed is ignored', async () => {
      const server = world();
      server.seed(setField('task', 'paint', 'recurrence', { kind: 'fixed', every: 0 }, at(11), alice));
      const { replica } = await device(server);
      expect(replica.state().tasks.get('paint')?.recurrence).toBeNull();
    });
  });

  describe('forget', () => {
    test('drops the task, links touching it, and its history', async () => {
      const server = world();
      const { replica, store } = await device(server);
      await replica.addLink('paint', 'fence');
      await replica.sync();
      expect(replica.history('paint').length).toBeGreaterThan(2);

      server.forget({ type: 'task', id: 'paint' });
      await replica.sync();

      expect(replica.state().tasks.has('paint')).toBe(false);
      expect(replica.state().links.size).toBe(0);
      expect(replica.history('paint')).toEqual([]);
      expect(replica.history('fence')).toHaveLength(2);
      const stored = await store.load();
      expect(stored?.confirmed.some((op) => op.record.id === 'paint' || op.record.type === 'link')).toBe(false);
    });
  });

  describe('purge', () => {
    test("drops the task and its subtasks with their operations, keeps its link's operations in the other end's history, and keeps rejected edits", async () => {
      const server = world();
      const { replica, store } = await device(server);
      const link = await replica.addLink('paint', 'fence');
      if (!link.ok) throw new Error('expected ok');
      expect((await replica.addSubtask('paint', 'Brush')).ok).toBe(true);
      await replica.sync();
      server.reject = (op) => (op.record.id === 'paint' ? { code: 'not-found' } : undefined);
      await replica.setTaskField('paint', 'notes', 'Blue');
      await replica.sync();
      server.reject = undefined;

      server.purge({ type: 'task', id: 'paint' });
      await replica.sync();

      const state = replica.state();
      expect(state.tasks.has('paint') || state.trash.tasks.has('paint')).toBe(false);
      expect(state.links.size + state.trash.links.size).toBe(0);
      expect(state.subtasks.size + state.trash.subtasks.size).toBe(0);
      expect(replica.history('fence').filter((e) => e.recordType === 'link').map((e) => e.change)).toEqual([
        { kind: 'createLink', prerequisiteId: 'paint', postrequisiteId: 'fence' },
      ]);
      const stored = await store.load();
      expect(stored?.confirmed.some((op) => op.record.id === 'paint' || op.record.type === 'subtask')).toBe(false);
      expect(stored?.confirmed.some((op) => op.record.id === link.id)).toBe(true);
      expect(replica.rejected().map((r) => [r.op.record.id, r.code])).toEqual([['paint', 'not-found']]);

      // As stored: reopened, the device shows the same.
      const reopened = await Replica.open({ store, transport: offline(), userId: alice, deviceId: 'phone' });
      expect(reopened.state().links.size).toBe(0);
      expect(reopened.history('fence').some((e) => e.recordType === 'link')).toBe(true);
    });

    test('a pending deletePermanently hides the item from the Trash at once, with its links and subtasks', async () => {
      const server = world();
      const { replica, net } = await device(server);
      await replica.addLink('paint', 'fence');
      expect((await replica.addSubtask('paint', 'Brush')).ok).toBe(true);
      await replica.trashTask('paint');
      await replica.sync();
      net.use(offline());

      expect(await replica.deletePermanently({ type: 'task', id: 'paint' })).toEqual({ ok: true, value: undefined });
      const state = replica.state();
      expect(state.trash.tasks.has('paint')).toBe(false);
      expect(state.trash.links.size + state.links.size).toBe(0);
      expect(state.trash.subtasks.size + state.subtasks.size).toBe(0);
      expect(state.tasks.has('fence')).toBe(true);

      await replica.trashList('inbox');
      expect(await replica.deletePermanently({ type: 'list', id: 'inbox' })).toEqual({ ok: true, value: undefined });
      expect(replica.state().trash.lists.size).toBe(0);
      expect(replica.state().trash.tasks.size).toBe(0);
    });

    test("a deletePermanently answered not-found (already deleted elsewhere) is dropped, not listed under couldn't sync", async () => {
      const server = world();
      const { replica } = await device(server);
      await replica.trashTask('paint');
      await replica.sync();
      server.reject = (op) => (op.meta?.kind === 'deletePermanently' ? { code: 'not-found' } : undefined);
      await replica.deletePermanently({ type: 'task', id: 'paint' });
      await replica.sync();
      expect(replica.pending()).toEqual([]);
      expect(replica.rejected()).toEqual([]);
    });
  });

  describe('sessions', () => {
    test('session-revoked wipes everything, including pending operations', async () => {
      const { replica, store, net } = await device(world());
      await replica.createTask('inbox', 'Buy milk');
      net.use(failing(new SessionError('session-revoked')));

      await replica.sync();

      expect(replica.status()).toBe('revoked');
      expect(await store.load()).toBeNull();
      expect(replica.state().tasks.size).toBe(0);
      expect(replica.state().lists.size).toBe(0);
      expect(replica.pending()).toEqual([]);
    });

    test('session-expired logs out and keeps pending operations', async () => {
      const { replica, store, net } = await device(world());
      await replica.createTask('inbox', 'Buy milk');
      net.use(failing(new SessionError('session-expired')));

      await replica.sync();

      expect(replica.status()).toBe('logged-out');
      expect(replica.pending()).toHaveLength(2);
      expect((await store.load())?.pending).toHaveLength(2);
      expect(titles(replica)).toContain('Buy milk');
    });

    test('a new transport (e.g. after logging in again) replaces the old one, and the next sync sends the outbox', async () => {
      const server = world();
      const { replica, net } = await device(server);
      await replica.createTask('inbox', 'Buy milk');
      net.use(failing(new SessionError('session-expired')));
      await replica.sync();
      expect(replica.status()).toBe('logged-out');

      replica.useTransport(server.transport(alice));
      expect(replica.status()).toBe('ok');
      await replica.sync();

      expect(replica.status()).toBe('ok');
      expect(replica.pending()).toEqual([]);
    });

    test('a sync asked for while the session is found expired sends nothing more', async () => {
      const { replica, net } = await device(world());
      await replica.createTask('inbox', 'Buy milk');
      let pushes = 0;
      net.use({
        ...failing(new SessionError('session-expired')),
        push: () => {
          pushes += 1;
          if (pushes === 1) void replica.sync();
          return Promise.reject(new SessionError('session-expired'));
        },
      });

      await replica.sync();

      expect(replica.status()).toBe('logged-out');
      expect(pushes).toBe(1);
    });

    test("the old session's late session-expired doesn't stop the sync after logging in again", async () => {
      const server = world();
      const { replica, net } = await device(server);
      await replica.createTask('inbox', 'Buy milk');
      let expire = (): void => undefined;
      net.use({
        ...failing(new SessionError('session-expired')),
        push: () => new Promise((_resolve, reject) => {
          expire = () => { reject(new SessionError('session-expired')); };
        }),
      });
      const syncing = replica.sync();
      await ticks();

      replica.useTransport(server.transport(alice));
      const again = replica.sync();
      expire();
      await syncing;
      await again;

      expect(replica.status()).toBe('ok');
      expect(replica.pending()).toEqual([]);
    });
  });

  describe('refused syncs', () => {
    test('a refused sync is stuck, says why, and keeps the outbox', async () => {
      const { replica, store, net } = await device(world());
      await replica.createTask('inbox', 'Buy milk');
      net.use(failing(new RefusedError(400, 'bad-request')));

      await replica.sync();

      expect(replica.status()).toBe('stuck');
      expect(replica.statusReason()).toBe('bad-request');
      expect(replica.pending()).toHaveLength(2);
      expect((await store.load())?.pending).toHaveLength(2);
      expect(titles(replica)).toContain('Buy milk');
    });

    test("a reply the app can't read is stuck with invalid-reply, and keeps the outbox", async () => {
      const { replica, net } = await device(world());
      await replica.createTask('inbox', 'Buy milk');
      net.use(failing(new InvalidReplyError(new Error('bad entry'))));

      await replica.sync();

      expect(replica.status()).toBe('stuck');
      expect(replica.statusReason()).toBe('invalid-reply');
      expect(replica.pending()).toHaveLength(2);
    });

    test('any other failure is stuck with unknown, and still throws', async () => {
      const { replica, net } = await device(world());
      await replica.createTask('inbox', 'Buy milk');
      const boom = new Error('boom');
      net.use(failing(boom));

      await expect(replica.sync()).rejects.toBe(boom);

      expect(replica.status()).toBe('stuck');
      expect(replica.statusReason()).toBe('unknown');
      expect(replica.pending()).toHaveLength(2);
    });

    test('a later successful sync returns to ok', async () => {
      const server = world();
      const { replica, net } = await device(server);
      await replica.createTask('inbox', 'Buy milk');
      net.use(failing(new RefusedError(400, 'bad-request')));
      await replica.sync();

      net.use(server.transport(alice));
      await replica.sync();

      expect(replica.status()).toBe('ok');
      expect(replica.statusReason()).toBeNull();
      expect(replica.pending()).toEqual([]);
    });

    test('a server on a newer major version means the app is outdated, keeping the outbox', async () => {
      const { replica, net } = await device(world());
      await replica.createTask('inbox', 'Buy milk');
      net.use(failing(new VersionError('2.0', '1.0')));

      await replica.sync();

      expect(replica.status()).toBe('app-outdated');
      expect(replica.statusReason()).toBeNull();
      expect(replica.pending()).toHaveLength(2);
    });

    test('any other version refusal means the server is outdated', async () => {
      const { replica, net } = await device(world());
      await replica.createTask('inbox', 'Buy milk');
      net.use(failing(new VersionError('1.0', '3.0')));

      await replica.sync();

      expect(replica.status()).toBe('server-outdated');
      expect(replica.pending()).toHaveLength(2);
    });
  });

  test('pulling the same page twice does not duplicate history', async () => {
    const server = world();
    const { replica, store } = await device(server, { transport: repeatFirstPage(server.transport(alice)) });
    expect(replica.history('paint')).toHaveLength(2);
    expect((await store.load())?.confirmed).toHaveLength(server.entries.length);
  });

  test('after pulling an operation from the future, the next local operation is later', async () => {
    const server = world();
    const future = at(T0 + 10_000_000, 'b');
    server.seed(setField('task', 'paint', 'title', 'Buy red paint', future, bob));
    const { replica } = await device(server);

    await replica.setTaskField('paint', 'title', 'Buy paint');

    const [op] = replica.pending();
    expect(op && compareHlc(op.hlc, future)).toBe(1);
    expect(replica.state().tasks.get('paint')?.title).toBe('Buy paint');
  });

  test('pushes in batches of up to 500', async () => {
    const server = world();
    const { replica } = await device(server);
    for (let i = 0; i < 251; i++) await replica.createTask('inbox', `Task ${String(i)}`);
    server.pushSizes.length = 0;

    await replica.sync();

    expect(server.pushSizes).toEqual([500, 2]);
    expect(replica.pending()).toEqual([]);
  });

  test('overlapping sync calls are coalesced', async () => {
    const server = world();
    const { replica } = await device(server);
    await replica.createTask('inbox', 'Buy milk');
    server.pushSizes.length = 0;

    await Promise.all([replica.sync(), replica.sync(), replica.sync()]);

    expect(server.pushSizes).toEqual([2]);
  });

  test('a store failure during a live sync reaches onError', async () => {
    const server = world();
    const crashing = crashingStore();
    const errors: unknown[] = [];
    const { replica } = await device(server, { store: crashing.store, onError: (e) => errors.push(e) });
    const stop = replica.startLive();
    crashing.crashAt('appendConfirmed');

    server.seed(createTask('milk', 'inbox', at(20, 'b'), bob));

    await vi.waitFor(() => {
      expect(errors).toEqual([new Error('store-crashed')]);
    });
    stop();
  });

  test('startLive syncs when the feed grows', async () => {
    const server = world();
    const { replica } = await device(server);
    const stop = replica.startLive();

    server.seed(createTask('milk', 'inbox', at(20, 'b'), bob), setField('task', 'milk', 'title', 'Milk', at(21, 'b'), bob));

    await vi.waitFor(() => {
      expect(titles(replica)).toContain('Milk');
    });
    stop();
  });

  test('while live, a local edit is pushed as it happens', async () => {
    const server = world();
    const { replica } = await device(server);
    const stop = replica.startLive();

    await replica.setTaskField('fence', 'title', 'Paint the fence');

    await vi.waitFor(() => {
      expect(replica.pending()).toEqual([]);
    });
    expect(server.entries.length).toBeGreaterThan(world().entries.length);
    stop();
  });

  test('once live updates stop, local edits wait for the next sync', async () => {
    const server = world();
    const { replica } = await device(server);
    replica.startLive()();

    await replica.setTaskField('fence', 'title', 'Paint the fence');
    // Long enough for a sync over the fake transport, which answers at once.
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();

    expect(replica.pending()).toHaveLength(1);
  });

  test('while live, a local edit made after the session ended is not pushed', async () => {
    const server = world();
    const { replica, net } = await device(server);
    const stop = replica.startLive();
    net.use(failing(new SessionError('session-expired')));
    await replica.sync();
    expect(replica.status()).toBe('logged-out');

    net.use(server.transport(alice));
    await replica.setTaskField('fence', 'title', 'Paint the fence');
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();

    expect(replica.pending()).toHaveLength(1);
    expect(replica.status()).toBe('logged-out');
    stop();
  });

  describe('unknown feed entries', () => {
    test('are stored, and the entries around them still apply', async () => {
      const server = world();
      server.seed(createTask('milk', 'inbox', at(20, 'b'), bob));
      server.seedUnknown({ kind: 'op', op: { record: { type: 'comment', id: 'urgent' } } });
      server.seed(setField('task', 'milk', 'title', 'Milk', at(21, 'b'), bob));
      const { replica, store } = await device(server);

      expect(titles(replica)).toContain('Milk');
      expect(replica.status()).toBe('ok');
      const stored = await store.load();
      expect(stored?.unknown).toHaveLength(1);
      expect(stored?.cursor).toBe(server.entries.length);
    });

    test('are applied once the app knows them, and then dropped', async () => {
      const server = world();
      const { store } = await device(server, { transport: offline() });
      const id = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
      const entry = {
        id: 100,
        kind: 'op',
        op: {
          id,
          action: id,
          hlc: '000001700000000:000000:node-a',
          record: { type: 'list', id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c' },
          meta: { kind: 'createList' },
          content: null,
          seq: 100,
          authorId: id,
        },
      };
      const stillUnknown = { id: 101, kind: 'op', op: { record: { type: 'comment', id } } };
      await store.putUnknown([entry, stillUnknown], 101);

      const { replica } = await device(server, { store, transport: offline() });

      expect(replica.state().lists.has('0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c')).toBe(true);
      expect((await store.load())?.unknown).toEqual([stillUnknown]);
      expect((await store.load())?.cursor).toBe(101);
    });
  });
});

describe('close', () => {
  /** A transport whose next push or pull waits until `answer` is called; the requests made are counted. */
  function waiting(inner: Transport, kind: 'push' | 'pull') {
    const calls = { push: 0, pull: 0 };
    let answer = (): void => undefined;
    let gate: Promise<void> | null = new Promise((resolve) => {
      answer = resolve;
    });
    const through = async <T>(of: 'push' | 'pull', call: () => Promise<T>): Promise<T> => {
      calls[of] += 1;
      const wait = of === kind ? gate : null;
      if (wait !== null) gate = null;
      const reply = call();
      reply.catch(() => undefined);
      await wait;
      return reply;
    };
    const transport: Transport = {
      ...inner,
      push: (ops) => through('push', () => inner.push(ops)),
      pull: (after, limit) => through('pull', () => inner.pull(after, limit)),
    };
    return { transport, calls, answer: () => { answer(); } };
  }

  /** The store's state, for comparing before and after. */
  const stored = async (store: ReplicaStore) => JSON.stringify(await store.load());

  test('a push answered after closing changes nothing, and nothing more is sent', async () => {
    const server = world();
    const { replica, store, net } = await device(server);
    const slow = waiting(server.transport(alice), 'push');
    net.use(slow.transport);
    await replica.createTask('inbox', 'Buy milk');
    const syncing = replica.sync();
    await vi.waitFor(() => { expect(slow.calls.push).toBe(1); });
    await replica.createList('Private');
    const before = await stored(store);
    const listener = vi.fn();
    replica.onChange(listener);

    // It doesn't wait for the server's answer.
    await replica.close();
    slow.answer();
    await syncing;

    expect(slow.calls).toEqual({ push: 1, pull: 0 });
    expect(await stored(store)).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(replica.status()).toBe('ok');
  });

  test('a page pulled after closing is not stored, and the cursor stays', async () => {
    const server = world();
    const { replica, store, net } = await device(server);
    const slow = waiting(server.transport(alice), 'pull');
    net.use(slow.transport);
    server.seed(createTask('milk', 'inbox', at(20, 'b'), bob));
    const syncing = replica.sync();
    await vi.waitFor(() => { expect(slow.calls.pull).toBe(1); });
    const before = await stored(store);

    await replica.close();
    slow.answer();
    await syncing;

    expect(await stored(store)).toBe(before);
    expect(replica.status()).toBe('ok');
  });

  test.each(['session-revoked', 'session-expired'] as const)('a late %s neither wipes nor changes the status', async (code) => {
    const server = world();
    const { replica, store, net } = await device(server);
    const slow = waiting(failing(new SessionError(code)), 'pull');
    net.use(slow.transport);
    const syncing = replica.sync();
    await vi.waitFor(() => { expect(slow.calls.pull).toBe(1); });
    const before = await stored(store);

    await replica.close();
    slow.answer();
    await syncing;

    expect(await stored(store)).toBe(before);
    expect(replica.status()).toBe('ok');
  });

  test('waits for the store writes already made, and makes no more', async () => {
    const server = world();
    const { replica, store, net } = await device(server);
    let land = (): void => undefined;
    const landing = new Promise<void>((resolve) => {
      land = resolve;
    });
    const append = store.appendConfirmed.bind(store);
    const appending = vi.fn(async (...args: Parameters<typeof append>) => {
      await landing;
      await append(...args);
    });
    store.appendConfirmed = appending;
    const removing = vi.spyOn(store, 'removePending');
    net.use(server.transport(alice));
    await replica.createTask('inbox', 'Buy milk');
    const syncing = replica.sync();
    await vi.waitFor(() => { expect(appending).toHaveBeenCalledTimes(1); });

    let closed = false;
    const closing = replica.close().then(() => {
      closed = true;
    });
    await ticks();
    expect(closed).toBe(false);
    land();
    await closing;
    await syncing;

    expect(appending).toHaveBeenCalledTimes(1);
    expect(removing).not.toHaveBeenCalled();
    expect(replica.status()).toBe('ok');
  });

  test('a store write that fails after closing goes nowhere', async () => {
    const onError = vi.fn();
    const server = world();
    const { replica, store } = await device(server, { onError });
    let fail = (): void => undefined;
    const appending = vi.fn(() => new Promise<void>((_resolve, reject) => {
      fail = () => { reject(new Error('store-full')); };
    }));
    store.appendConfirmed = appending;
    replica.startLive();
    await replica.createTask('inbox', 'Buy milk');
    await vi.waitFor(() => { expect(appending).toHaveBeenCalledTimes(1); });

    const closing = replica.close();
    fail();
    await closing;
    await replica.sync();

    expect(onError).not.toHaveBeenCalled();
    expect(replica.status()).toBe('ok');
  });

  test('edits, Undo and discarding reject once closed, and change nothing', async () => {
    const server = world();
    const { replica, store, net } = await device(server);
    server.reject = () => ({ code: 'forbidden' });
    await replica.createList('Refused');
    await replica.sync();
    net.use(offline());
    const [refused] = replica.rejected();
    const action = replica.newAction();
    await replica.createList('Held', { action });
    const before = await stored(store);
    const shown = replica.state();

    await replica.close();

    await expect(replica.createList('House')).rejects.toBeInstanceOf(ReplicaClosedError);
    await expect(replica.setTaskField('paint', 'title', 'Paint')).rejects.toBeInstanceOf(ReplicaClosedError);
    await expect(replica.undoHeld()).rejects.toBeInstanceOf(ReplicaClosedError);
    await expect(replica.applyHeld()).rejects.toBeInstanceOf(ReplicaClosedError);
    await expect(replica.discardRejected(refused?.op.id ?? '')).rejects.toBeInstanceOf(ReplicaClosedError);
    expect(replica.rejected()).toContain(refused);
    expect(replica.state()).toBe(shown);
    expect(await stored(store)).toBe(before);
    // Closing again is fine.
    await replica.close();
  });

  test('a closed replica starts no live updates and no sync', async () => {
    const server = world();
    const { replica } = await device(server);
    await replica.close();
    const transport = { ...server.transport(alice), subscribe: vi.fn(() => () => undefined), pull: vi.fn() };
    replica.useTransport(transport);
    replica.startLive()();
    await replica.sync();
    expect(transport.subscribe).not.toHaveBeenCalled();
    expect(transport.pull).not.toHaveBeenCalled();
  });
});

test('a device description refused earlier that the store cannot drop does not stop the replica from opening', async () => {
  const server = world();
  const { replica, store } = await device(server);
  server.reject = () => ({ code: 'forbidden' });
  await replica.createList('Refused');
  await replica.sync();
  const description: Operation = {
    id: 'described',
    action: 'described',
    hlc: at(1, 'phone'),
    record: { type: 'settings', id: alice },
    meta: null,
    content: { field: deviceField('phone'), value: { kind: 'android' }, replaces: null },
  };
  await store.putRejected({ op: description, code: 'invalid', at: '2026-11-13T10:00:00.000Z' });
  vi.spyOn(store, 'removeRejected').mockRejectedValueOnce(new Error('store-full'));
  const onError = vi.fn();

  const reopened = (await device(server, { store, onError })).replica;

  expect(onError.mock.calls).toEqual([[new Error('store-full')]]);
  expect(reopened.rejected().map((r) => r.op.record.type)).toEqual(['list', 'list']);
  expect(titles(reopened)).toContain('Paint fence');
});

describe('a store write that fails during a sync', () => {
  /** Makes the store refuse the next call of `method`. */
  function failNext(store: ReplicaStore, method: Mutation): void {
    vi.spyOn(store, method).mockImplementationOnce(() => Promise.reject(new Error('store-full')));
  }

  /** What a device shows and would send, whatever order its operations came in. */
  const shown = (replica: Replica) => {
    const { lists, tasks, links, subtasks, trash } = replica.state();
    const sorted = <T>(map: ReadonlyMap<string, T>) => [...map].sort(([a], [b]) => a.localeCompare(b));
    return {
      lists: sorted(lists),
      tasks: sorted(tasks),
      links: sorted(links),
      subtasks: sorted(subtasks),
      trash: sorted(trash.tasks),
      history: sorted(tasks).map(([id]) => replica.history(id)),
      pending: replica.pending(),
      rejected: replica.rejected(),
    };
  };

  /** Checks that the device, and one reopened from its store, are as one that starts afresh. */
  async function expectLikeFresh(server: FakeServer, { replica, store }: { replica: Replica; store: ReplicaStore }): Promise<void> {
    const reopened = (await device(server, { store, transport: offline() })).replica;
    const fresh = (await device(server)).replica;
    expect(shown(replica)).toEqual(shown(fresh));
    expect(shown(reopened)).toEqual(shown(fresh));
    expect((await store.load())?.cursor).toBe(server.entries.length);
  }

  const milk = [createTask('milk', 'inbox', at(20), alice), setField('task', 'milk', 'title', 'Milk', at(21), alice)] as const;
  const eggs = [createTask('eggs', 'inbox', at(30), alice), setField('task', 'eggs', 'title', 'Eggs', at(31), alice)] as const;

  test('pulled operations that were not stored come again', async () => {
    const server = world();
    const phone = await device(server);
    server.seed(...milk);
    failNext(phone.store, 'appendConfirmed');

    await expect(phone.replica.sync()).rejects.toThrow('store-full');
    expect(phone.replica.status()).toBe('stuck');
    await phone.replica.sync();
    server.seed(...eggs);
    await phone.replica.sync();

    expect(phone.replica.status()).toBe('ok');
    expect(titles(phone.replica)).toEqual(expect.arrayContaining(['Milk', 'Eggs']));
    await expectLikeFresh(server, phone);
  });

  test.each([
    ['forget', 'forget'],
    ['forget', 'appendConfirmed'],
    ['purge', 'purge'],
    ['purge', 'appendConfirmed'],
  ] as const)('a page with a %s comes again when %s fails', async (kind, method) => {
    const server = world();
    const phone = await device(server);
    server.seed(...milk);
    server[kind]({ type: 'task', id: 'fence' });
    server.seed(...eggs);
    failNext(phone.store, method);

    await expect(phone.replica.sync()).rejects.toThrow('store-full');
    await phone.replica.sync();

    expect(titles(phone.replica)).not.toContain('Paint fence');
    // The fake server's feed keeps what was forgotten, so a fresh device is told to forget it too.
    await expectLikeFresh(server, phone);
  });

  test('entries it does not know that were not stored come again', async () => {
    const server = world();
    const phone = await device(server);
    server.seedUnknown({ kind: 'merge' });
    server.seed(...milk);
    failNext(phone.store, 'putUnknown');

    await expect(phone.replica.sync()).rejects.toThrow('store-full');
    await phone.replica.sync();

    expect((await phone.store.load())?.unknown).toHaveLength(1);
    await expectLikeFresh(server, phone);
  });

  test.each(['appendConfirmed', 'removePending'] as const)('an accepted change is kept when %s fails, and sent once', async (method) => {
    const server = world();
    const phone = await device(server);
    await phone.replica.setTaskField('paint', 'title', 'Buy white paint');
    failNext(phone.store, method);

    await expect(phone.replica.sync()).rejects.toThrow('store-full');
    expect(titles(phone.replica)).toContain('Buy white paint');
    await phone.replica.sync();

    expect(phone.replica.pending()).toEqual([]);
    expect((await phone.store.load())?.pending).toEqual([]);
    await expectLikeFresh(server, phone);
  });

  test.each(['putRejected', 'removePending'] as const)('a refused change is listed once when %s fails', async (method) => {
    const server = world();
    const phone = await device(server);
    server.reject = () => ({ code: 'forbidden' });
    await phone.replica.setTaskField('paint', 'title', 'Buy white paint');
    failNext(phone.store, method);

    await expect(phone.replica.sync()).rejects.toThrow('store-full');
    await phone.replica.sync();

    expect(phone.replica.rejected()).toHaveLength(1);
    expect(phone.replica.pending()).toEqual([]);
    const stored = await phone.store.load();
    expect(stored?.rejected).toHaveLength(1);
    expect(stored?.pending).toEqual([]);
  });
});

describe('retrying a sync the device failed', () => {
  /** Timers the test runs by hand: those waiting, with how long each waits. */
  function timers() {
    const waiting: { fn: () => void; ms: number }[] = [];
    return {
      waits: () => waiting.map(({ ms }) => ms),
      schedule: (fn: () => void, ms: number) => {
        const timer = { fn, ms };
        waiting.push(timer);
        return () => {
          if (waiting.includes(timer)) waiting.splice(waiting.indexOf(timer), 1);
        };
      },
      fire: () => {
        waiting.shift()?.fn();
      },
    };
  }

  /** A live device whose store refuses what syncs bring it while `full` is on. */
  async function liveDevice() {
    const server = world();
    const store = new MemoryStore();
    const disk = { full: false };
    const append = store.appendConfirmed.bind(store);
    store.appendConfirmed = (ops, cursor) => (disk.full ? Promise.reject(new Error('store-full')) : append(ops, cursor));
    const net = switchable(server.transport(alice));
    const clock = timers();
    const errors: unknown[] = [];
    const replica = await Replica.open({
      store,
      transport: net,
      userId: alice,
      deviceId: 'phone',
      schedule: clock.schedule,
      onError: (error) => errors.push(error),
    });
    await replica.sync();
    const stop = replica.startLive();
    /** Runs the waiting timer, and waits for the sync it starts to end. */
    const retry = async (): Promise<void> => {
      clock.fire();
      await replica.sync().catch(() => undefined);
    };
    return { server, replica, net, disk, clock, errors, stop, retry };
  }
  const milk = createTask('milk', 'inbox', at(20), alice);

  test('it tries again by itself, and catches up once the store works', async () => {
    const { server, replica, disk, clock, errors } = await liveDevice();
    disk.full = true;
    server.seed(milk);
    await vi.waitFor(() => {
      expect(clock.waits()).toEqual([5_000]);
    });
    expect([replica.status(), replica.statusReason()]).toEqual(['stuck', 'unknown']);
    expect(errors).toHaveLength(1);

    disk.full = false;
    clock.fire();
    await vi.waitFor(() => {
      expect(replica.status()).toBe('ok');
    });
    expect(replica.state().tasks.has('milk')).toBe(true);
    expect(clock.waits()).toEqual([]);
  });

  test('it waits longer after each failure, at most 5 minutes, reports the run of failures once, and starts over after a success', async () => {
    const { server, replica, disk, clock, errors } = await liveDevice();
    disk.full = true;
    server.seed(milk);
    const waits: number[] = [];
    for (let i = 0; i < 8; i++) {
      await vi.waitFor(() => {
        expect(clock.waits()).toHaveLength(1);
      });
      waits.push(...clock.waits());
      clock.fire();
    }
    expect(waits).toEqual([5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000]);
    expect(errors).toHaveLength(1);
    await vi.waitFor(() => {
      expect(clock.waits()).toHaveLength(1);
    });

    disk.full = false;
    await replica.sync();
    expect(clock.waits()).toEqual([]);
    disk.full = true;
    server.seed(createTask('eggs', 'inbox', at(30), alice));
    await vi.waitFor(() => {
      expect(clock.waits()).toEqual([5_000]);
    });
    expect(errors).toHaveLength(2);
  });

  test("a retry that can't reach the server keeps retrying, as no reconnect may come", async () => {
    const { server, replica, net, disk, clock } = await liveDevice();
    disk.full = true;
    server.seed(milk);
    await vi.waitFor(() => {
      expect(clock.waits()).toEqual([5_000]);
    });
    disk.full = false;
    net.use(failing(new NetworkError()));
    clock.fire();
    await vi.waitFor(() => {
      expect(replica.status()).toBe('offline');
    });
    expect(clock.waits()).toEqual([10_000]);

    net.use(server.transport(alice));
    clock.fire();
    await vi.waitFor(() => {
      expect(replica.status()).toBe('ok');
    });
    expect(replica.state().tasks.has('milk')).toBe(true);
    expect(clock.waits()).toEqual([]);
  });

  test('nothing is retried once live updates stop or the replica closes', async () => {
    for (const how of ['stop', 'close'] as const) {
      const { server, replica, disk, clock, stop } = await liveDevice();
      disk.full = true;
      server.seed(milk);
      await vi.waitFor(() => {
        expect(clock.waits()).toHaveLength(1);
      });
      if (how === 'stop') stop();
      else await replica.close();
      expect(clock.waits(), how).toEqual([]);
      if (how === 'stop') await expect(replica.sync()).rejects.toThrow('store-full');
      expect(clock.waits(), how).toEqual([]);
    }
  });

  test.each([
    ['refused', new RefusedError(400, 'bad-request')],
    ['unreadable', new InvalidReplyError(new Error('bad entry'))],
    ['offline', new NetworkError()],
  ])('a sync that ends %s is not retried by this timer', async (_, error) => {
    const { net, clock, retry } = await liveDevice();
    net.use(failing(error));
    await retry();
    expect(clock.waits()).toEqual([]);
  });
});

describe('push batching', () => {
  test('large operations are pushed in batches that stay within the size bound', async () => {
    const server = world();
    const base = server.transport(alice);
    const sizes: number[] = [];
    const transport: Transport = {
      ...base,
      push(ops) {
        sizes.push(JSON.stringify({ ops }).length * 3);
        return base.push(ops);
      },
    };
    const { replica } = await device(server, { transport });
    const notes = 'é'.repeat(100_000);
    for (let i = 0; i < 20; i++) await replica.createTask('inbox', `Large ${String(i)}`, notes);
    await replica.sync();
    expect(sizes.length).toBeGreaterThan(1);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(768 * 1024);
    expect(replica.pending()).toEqual([]);
  });

  test('1,200 tiny operations go in batches of 500, 500 and 200', async () => {
    const server = world();
    const { replica } = await device(server);
    for (let i = 0; i < 600; i++) await replica.createTask('inbox', `T${String(i)}`);
    server.pushSizes.length = 0;
    await replica.sync();
    expect(server.pushSizes).toEqual([500, 500, 200]);
  });
});

describe('onChange', () => {
  test('runs once after createTask, not once per operation', async () => {
    const { replica } = await device(world());
    const listener = vi.fn();
    replica.onChange(listener);
    await replica.createTask('inbox', 'Buy milk', 'Two litres');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test('runs once per pulled page', async () => {
    const server = world();
    const { replica } = await device(server);
    const listener = vi.fn();
    replica.onChange(listener);
    // 600 operations: pages of 500 and 100.
    server.seed(...Array.from({ length: 600 }, (_, i) => setField('task', 'paint', 'notes', `n${String(i)}`, at(100 + i), alice)));
    await replica.sync();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  test('runs once when the status turns offline', async () => {
    const { replica, net } = await device(world());
    const listener = vi.fn();
    replica.onChange(listener);
    net.use(offline());
    await replica.sync();
    expect(replica.status()).toBe('offline');
    expect(listener).toHaveBeenCalledTimes(1);
    await replica.sync();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test('stops running after unsubscribing', async () => {
    const { replica } = await device(world());
    const listener = vi.fn();
    const unsubscribe = replica.onChange(listener);
    unsubscribe();
    await replica.createTask('inbox', 'Buy milk');
    expect(listener).not.toHaveBeenCalled();
  });

  test('a throwing listener reaches onError and the next listener still runs', async () => {
    const onError = vi.fn();
    const { replica } = await device(world(), { onError });
    const boom = new Error('boom');
    const next = vi.fn();
    replica.onChange(() => {
      throw boom;
    });
    replica.onChange(next);
    await replica.createTask('inbox', 'Buy milk');
    expect(onError).toHaveBeenCalledWith(boom);
    expect(next).toHaveBeenCalledTimes(1);
  });
});

describe('the Trash', () => {
  /** Alice's world, plus bob's Garage (alice edits it) with "Sweep", and bob's Attic, where alice edits only "Box". */
  function shared(): FakeServer {
    const server = world();
    server.seed(
      createList('garage', at(20, 'b'), bob),
      grant('g2', alice, { kind: 'list', id: 'garage' }, 'editor', at(21, 'b'), bob),
      createTask('sweep', 'garage', at(22, 'b'), bob),
      setField('task', 'sweep', 'title', 'Sweep', at(23, 'b'), bob),
      createList('attic', at(24, 'b'), bob),
      createTask('box', 'attic', at(25, 'b'), bob),
      grant('g3', alice, { kind: 'task', id: 'box' }, 'editor', at(26, 'b'), bob),
    );
    return server;
  }
  const nextUp = (replica: Replica): Set<string> => {
    const { tasks, links } = replica.state();
    return nextUpTaskIds(buildGraph(tasks.values(), links.values()));
  };
  const done = { ok: true, value: undefined };

  test('trashTask moves the task and its link to the trash, and restoreTask puts both back', async () => {
    const server = world();
    const { replica } = await device(server);
    await replica.addLink('paint', 'fence');
    expect(await replica.trashTask('paint')).toEqual(done);
    expect(replica.state().tasks.has('paint')).toBe(false);
    expect(replica.state().trash.tasks.get('paint')).toMatchObject({ title: 'Buy paint', trashed: { by: alice } });
    expect(replica.state().trash.links.size).toBe(1);
    expect(nextUp(replica)).toEqual(new Set(['fence']));

    expect(await replica.restoreTask('paint')).toEqual(done);
    expect(replica.state().tasks.has('paint')).toBe(true);
    expect(replica.state().links.size).toBe(1);
    expect(nextUp(replica)).toEqual(new Set(['paint']));
    expect(replica.pending().map((op) => op.meta?.kind)).toEqual(['createLink', 'trash', 'restore']);
  });

  test('trashTask can be held as one action, so undoing it leaves the task where it was', async () => {
    const { replica } = await device(world());
    const action = replica.newAction();
    expect(await replica.trashTask('paint', { action })).toEqual(done);
    expect(replica.state().tasks.has('paint')).toBe(false);
    await replica.undoHeld();
    expect(replica.state().tasks.has('paint')).toBe(true);
    expect(replica.pending()).toEqual([]);
  });

  test("a list editor can trash a task; an editor of the single task, or a viewer, can't", async () => {
    const server = shared();
    server.seed(createTask('oil', 'shed', at(30, 'b'), bob));
    const { replica } = await device(server);
    expect(await replica.trashTask('sweep')).toEqual(done);
    expect(await replica.trashTask('box')).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
    expect(await replica.trashTask('oil')).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
    expect(await replica.trashTask('ghost')).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
  });

  test('only the owner can trash or restore a list; trashing it moves its tasks too', async () => {
    const server = shared();
    const { replica } = await device(server);
    expect(await replica.trashList('garage')).toEqual({ ok: false, errors: [{ field: 'listId', code: 'forbidden' }] });
    expect(await replica.trashList('inbox')).toEqual(done);
    expect(replica.state().lists.has('inbox')).toBe(false);
    expect([...replica.state().trash.tasks.values()].map((t) => [t.id, t.trashed])).toEqual([
      ['paint', null],
      ['fence', null],
    ]);
    expect(await replica.restoreList('inbox')).toEqual(done);
    expect(replica.state().lists.has('inbox')).toBe(true);
    expect(replica.state().tasks.has('paint')).toBe(true);
  });

  test("restoring a task in a trashed list sends restore on the list, which only the list's owner may do", async () => {
    const server = shared();
    server.seed(trash('list', 'garage', at(40, 'b'), bob));
    const { replica } = await device(server);
    expect(await replica.restoreTask('sweep')).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
    expect(await replica.restoreTask('paint')).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'invalid' }] });
    expect(await replica.restoreList('inbox')).toEqual({ ok: false, errors: [{ field: 'listId', code: 'invalid' }] });

    const mine = world();
    const own = await device(mine);
    await own.replica.trashList('inbox');
    expect(await own.replica.restoreTask('paint')).toEqual(done);
    expect(own.replica.pending().at(-1)).toMatchObject({ record: { type: 'list', id: 'inbox' }, meta: { kind: 'restore' } });
    expect(own.replica.state().tasks.has('paint')).toBe(true);
  });

  test('restoring a task trashed on its own before its list restores both, in one change', async () => {
    const { replica } = await device(world());
    expect(await replica.trashTask('paint')).toEqual(done);
    expect(await replica.trashList('inbox')).toEqual(done);
    expect(await replica.restoreTask('paint')).toEqual(done);
    expect(replica.state().lists.has('inbox')).toBe(true);
    expect(replica.state().tasks.has('paint')).toBe(true);
    expect(replica.state().tasks.has('fence')).toBe(true);
    expect(replica.pending().slice(-2).map((op) => [op.record.type, op.meta?.kind])).toEqual([
      ['list', 'restore'],
      ['task', 'restore'],
    ]);
  });

  test('a link that would close a cycle through a trashed task is refused, here and in the link dialog check', async () => {
    const server = world();
    server.seed(createTask('stain', 'inbox', at(30), alice), setField('task', 'stain', 'title', 'Stain fence', at(31), alice));
    const { replica } = await device(server);
    // Buy paint → Paint fence → Stain fence, then Paint fence goes to the Trash.
    await replica.addLink('paint', 'fence');
    await replica.addLink('fence', 'stain');
    await replica.trashTask('fence');

    const cycle = { ok: false, rejection: { code: 'cycle', prerequisiteId: 'stain', postrequisiteId: 'paint' } };
    expect(await replica.addLink('stain', 'paint')).toEqual(cycle);
    const state = replica.state();
    const check = linkCheckerFor(accessData(state), state.tasks.values(), state.links.values(), alice, {
      tasks: state.trash.tasks.values(),
      links: state.trash.links.values(),
    });
    expect(check('stain', 'paint')).toEqual(cycle);
    // The trashed task counts as completed, so the path through it doesn't make this redundant.
    expect(check('paint', 'stain')).toEqual({ ok: true });
    expect((await replica.addLink('paint', 'stain')).ok).toBe(true);
  });

  test("a task in the Trash can't be moved, trashed on its own or with its list", async () => {
    const server = shared();
    server.seed(createList('garden', at(30), alice), trash('list', 'garage', at(40, 'b'), bob));
    const { replica } = await device(server);
    const invalid = { ok: false, errors: [{ field: 'taskId', code: 'invalid' }] };
    // Alice edits bob's trashed Garage: moving Sweep out would take it from the Trash without bob.
    expect(await replica.moveTask('sweep', 'inbox')).toEqual(invalid);
    await replica.trashTask('paint');
    expect(await replica.moveTask('paint', 'garden')).toEqual(invalid);
    await replica.trashList('inbox');
    expect(await replica.moveTask('fence', 'garden')).toEqual(invalid);
    expect(replica.pending().map((op) => op.meta?.kind)).toEqual(['trash', 'trash']);
  });

  test('deletePermanently needs the item in the Trash and the right to delete it', async () => {
    const server = shared();
    const { replica } = await device(server);
    const invalid = { ok: false, errors: [{ field: 'id', code: 'invalid' }] };
    expect(await replica.deletePermanently({ type: 'task', id: 'paint' })).toEqual(invalid);
    await replica.trashTask('paint');
    expect(await replica.deletePermanently({ type: 'task', id: 'paint' })).toEqual(done);
    expect(replica.pending().at(-1)).toMatchObject({ record: { type: 'task', id: 'paint' }, meta: { kind: 'deletePermanently' } });

    // A task in a trashed list goes with its list, not on its own.
    await replica.trashList('inbox');
    expect(await replica.deletePermanently({ type: 'task', id: 'fence' })).toEqual(invalid);
    expect(await replica.deletePermanently({ type: 'list', id: 'inbox' })).toEqual(done);
  });

  test("a rejected subtask edit is listed with the subtask's title", async () => {
    const server = world();
    server.seed(createSubtask('s1', 'paint', at(30), alice), setField('subtask', 's1', 'title', 'Brush', at(31), alice));
    const { replica } = await device(server);
    server.reject = () => ({ code: 'not-found' });
    await replica.setSubtaskField('s1', 'checked', true);
    await replica.sync();
    expect(replica.rejected()[0]?.title).toBe('Brush');
  });

  test('a rejected removal of a subtask is listed with the title of its task', async () => {
    const server = world();
    server.seed(createSubtask('s1', 'paint', at(30), alice), setField('subtask', 's1', 'title', 'Brush', at(31), alice));
    const { replica } = await device(server);
    server.reject = () => ({ code: 'forbidden' });
    await replica.removeSubtask('s1');
    await replica.sync();
    expect(replica.rejected()).toMatchObject([{ code: 'forbidden', title: 'Buy paint', op: { record: { type: 'subtask', id: 's1' }, meta: { kind: 'removeSubtask' } } }]);
  });

  test('a rejected edit to a trashed task keeps its title', async () => {
    const server = world();
    const { replica } = await device(server);
    await replica.trashTask('paint');
    await replica.sync();
    server.reject = () => ({ code: 'not-found' });
    await replica.setTaskField('paint', 'notes', 'Blue');
    await replica.sync();
    expect(replica.rejected()[0]?.title).toBe('Buy paint');
  });

  test("a trashed task's checklist can't be added to, trashed on its own or with its list", async () => {
    const { replica } = await device(world());
    const invalid = { ok: false, errors: [{ field: 'taskId', code: 'invalid' }] };
    await replica.trashTask('paint');
    expect(await replica.addSubtask('paint', 'Brush')).toEqual(invalid);
    await replica.trashList('inbox');
    expect(await replica.addSubtask('fence', 'Sand')).toEqual(invalid);
    expect(replica.state().trash.subtasks.size).toBe(0);
    expect(replica.pending().map((op) => op.meta?.kind)).toEqual(['trash', 'trash']);
  });

  test("a trashed task's subtasks can't be changed: each change is invalid, as they aren't live", async () => {
    const server = world();
    server.seed(
      createSubtask('s1', 'paint', at(30), alice),
      setField('subtask', 's1', 'position', 'a0', at(31), alice),
      createSubtask('s2', 'paint', at(32), alice),
      setField('subtask', 's2', 'position', 'a1', at(33), alice),
    );
    const { replica } = await device(server);
    const invalid = { ok: false, errors: [{ field: 'subtaskId', code: 'invalid' }] };
    await replica.trashTask('paint');
    expect(await replica.setSubtaskField('s1', 'title', 'Brush')).toEqual(invalid);
    expect(await replica.setSubtaskField('s1', 'checked', true)).toEqual(invalid);
    expect(await replica.moveSubtask('s1', 1)).toEqual(invalid);
    expect(await replica.removeSubtask('s1')).toEqual(invalid);
    expect(await replica.removeSubtask('ghost')).toEqual({ ok: false, errors: [{ field: 'subtaskId', code: 'forbidden' }] });
    expect(replica.pending().map((op) => op.meta?.kind)).toEqual(['trash']);
  });

  test('an edit to a trashed task lands on the trashed copy, which stays in the Trash (Review Focus 4)', async () => {
    const { replica } = await device(world());
    await replica.trashTask('paint');
    expect(await replica.setTaskField('paint', 'title', 'Buy blue paint')).toEqual(done);
    const state = replica.state();
    expect(state.tasks.has('paint')).toBe(false);
    expect(state.trash.tasks.get('paint')).toMatchObject({ title: 'Buy blue paint', trashed: { by: alice } });
  });
});

describe('what each edit replaced', () => {
  const kindOf = (change: HistoryEntry['change']): string => ('kind' in change ? change.kind : change.field);
  /** The changes to a field, or of these kinds, in the task's history (its links and subtasks included), oldest first. */
  const changes = (replica: Replica, taskId: string, ...kinds: string[]): HistoryEntry[] =>
    replica.history(taskId).filter((entry) => kinds.includes(kindOf(entry.change)));
  const last = (entries: HistoryEntry[]): HistoryEntry => {
    const entry = entries.at(-1);
    if (entry === undefined) throw new Error('expected a change');
    return entry;
  };
  /** Each one replaced the one before, and the first replaced `first`. */
  const expectChain = (entries: HistoryEntry[], first: string | null = null): void => {
    expect(entries.map((e) => e.replaces)).toEqual([first, ...entries.slice(0, -1).map((e) => e.opId)]);
  };

  test("the first rename replaces the creation's title, and the first notes replace nothing", async () => {
    const { replica } = await device(world());
    const id = unwrap(await replica.createTask('inbox', 'Buy milk'));
    await replica.setTaskField(id, 'title', 'Buy oat milk');
    await replica.setTaskField(id, 'notes', 'Two');
    expectChain(changes(replica, id, 'title'));
    expect(changes(replica, id, 'title')).toHaveLength(2);
    expect(last(changes(replica, id, 'notes')).replaces).toBeNull();
  });

  test('each edit replaces the one before, confirmed, pending, held or still being stored', async () => {
    const { replica, net } = await device(world());
    const seeded = last(changes(replica, 'paint', 'title')).opId;
    await replica.setTaskField('paint', 'title', 'confirmed');
    await replica.sync();
    expect(replica.pending()).toEqual([]);
    net.use(offline());
    await replica.setTaskField('paint', 'title', 'pending');
    await replica.setTaskField('paint', 'title', 'held', { action: replica.newAction() });
    const storing = replica.setTaskField('paint', 'title', 'storing');
    await Promise.all([storing, replica.setTaskField('paint', 'title', 'last')]);

    const titles = changes(replica, 'paint', 'title').slice(1);
    expect(titles.map((e) => (e.change as { value: unknown }).value)).toEqual(['confirmed', 'pending', 'held', 'storing', 'last']);
    expectChain(titles, seeded);
  });

  test('writer gives the operation with the highest clock, not the latest to arrive', async () => {
    const server = world();
    const { replica } = await device(server);
    const newer = setField('task', 'paint', 'notes', 'newer', at(20, 'b'), bob);
    server.seed(newer, setField('task', 'paint', 'notes', 'older', at(19, 'c'), bob));
    await replica.sync();
    expect(replica.writer({ type: 'task', id: 'paint' }, 'notes')).toBe(newer.id);
    expect(replica.writer({ type: 'task', id: 'paint' }, 'deadline')).toBeNull();
    await replica.setTaskField('paint', 'notes', 'mine');
    expect(last(changes(replica, 'paint', 'notes')).replaces).toBe(newer.id);
  });

  test("a task's moves are a chain that starts at null for the list it was created in", async () => {
    const { replica } = await device(world());
    const garden = unwrap(await replica.createList('Garden'));
    await replica.moveTask('paint', garden);
    await replica.moveTask('paint', 'inbox');
    expect(changes(replica, 'paint', 'moveTask')).toHaveLength(2);
    expectChain(changes(replica, 'paint', 'moveTask'));
  });

  test("trash and restore share a chain, a list's apart from its task's", async () => {
    const { replica, net } = await device(world());
    net.use(offline());
    const garden = unwrap(await replica.createList('Garden'));
    const rake = unwrap(await replica.createTask(garden, 'Buy rake'));
    await replica.trashTask(rake);
    await replica.restoreTask(rake);
    await replica.trashTask(rake);
    await replica.trashList(garden);
    // Restores the list and the task, in one action.
    await replica.restoreTask(rake);

    expectChain(changes(replica, rake, 'trash', 'restore'));
    const onList = replica.pending().filter((op) => op.record.id === garden && (op.meta?.kind === 'trash' || op.meta?.kind === 'restore'));
    expect(onList.map((op) => op.meta)).toEqual([
      { kind: 'trash', replaces: null },
      { kind: 'restore', replaces: onList[0]?.id },
    ]);
    expect(last(changes(replica, rake, 'restore')).action).toBe(onList[1]?.action);
  });

  describe('basedOn', () => {
    /** Alice's notes box was opened on bob's `seen`; his `unseen` arrived since. */
    async function openEditor() {
      const server = world();
      const { replica } = await device(server);
      const seen = setField('task', 'paint', 'notes', 'seen', at(20, 'b'), bob);
      const unseen = setField('task', 'paint', 'notes', 'unseen', at(21, 'b'), bob, { replaces: seen.id });
      server.seed(seen, unseen);
      await replica.sync();
      return { replica, seen, unseen };
    }

    test('an edit replaces the version its editor started from, not one that arrived since', async () => {
      const { replica, seen, unseen } = await openEditor();
      await replica.setTaskField('paint', 'notes', 'typed', { basedOn: { notes: seen.id } });
      expect(last(changes(replica, 'paint', 'notes')).replaces).toBe(seen.id);
      // Fields left out use the current operation.
      await replica.setTaskField('paint', 'notes', 'tapped', { basedOn: { title: null } });
      expect(last(changes(replica, 'paint', 'notes')).replaces).not.toBe(unseen.id);
      expect(last(changes(replica, 'paint', 'notes')).replaces).toBe(changes(replica, 'paint', 'notes').at(-2)?.opId);
    });

    test('later saves of the same typing replace the one before, even before it is stored', async () => {
      const { replica, seen } = await openEditor();
      const options = { basedOn: { notes: seen.id } };
      await Promise.all([replica.setTaskField('paint', 'notes', 'typed', options), replica.setTaskField('paint', 'notes', 'typed more', options)]);
      await replica.setTaskField('paint', 'notes', 'typed even more', options);
      expectChain(changes(replica, 'paint', 'notes').slice(2), seen.id);
    });

    test('null: nothing had set the field when the editor opened', async () => {
      const { replica } = await openEditor();
      const options = { basedOn: { notes: null } };
      await replica.setTaskField('paint', 'notes', 'typed', options);
      await replica.setTaskField('paint', 'notes', 'typed more', options);
      expectChain(changes(replica, 'paint', 'notes').slice(2), null);
    });

    test("another device's edit of the same version isn't followed", async () => {
      const { replica, seen, unseen } = await openEditor();
      await replica.setTaskField('paint', 'notes', 'one tap');
      expect(last(changes(replica, 'paint', 'notes')).replaces).toBe(unseen.id);
      await replica.setTaskField('paint', 'notes', 'typed', { basedOn: { notes: seen.id } });
      expect(last(changes(replica, 'paint', 'notes')).replaces).toBe(seen.id);
    });
  });

  describe('actions', () => {
    const ctx = { now: Temporal.Instant.from('2026-12-21T08:00:00Z'), timeZone: 'Europe/Paris' };
    const everyMonday: Recurrence = { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2026-12-21' };
    const pushedOps = (server: FakeServer): Operation[] => server.entries.flatMap((e) => (e.kind === 'op' && e.op.hlc.endsWith(':phone') ? [e.op] : []));

    test("one action's edits share its ID once pushed; edits without one each get their own", async () => {
      const server = world();
      const { replica } = await device(server);
      const action = replica.newAction();
      const milk = unwrap(await replica.createTask('inbox', 'Buy milk', 'Two', { action }));
      await replica.setTaskField(milk, 'deadline', '2026-12-24', { action });
      await replica.addLink('paint', milk, 'soft', 'On the way', { action });
      await replica.setTaskField('paint', 'title', 'Buy red paint');
      await replica.setTaskField('paint', 'notes', 'One tin');
      await replica.sync();

      const actions = pushedOps(server).map((op) => op.action);
      expect(actions).toHaveLength(9);
      expect(actions.slice(0, 7)).toEqual(Array(7).fill(action));
      expect(new Set(actions).size).toBe(3);
    });

    test.each<[string, number, (replica: Replica) => Promise<unknown>]>([
      ['createTask', 3, (replica) => replica.createTask('inbox', 'Buy milk', 'Two')],
      ['setRecurrence', 3, (replica) => replica.setRecurrence('paint', everyMonday, ctx)],
      ['addSubtask', 3, (replica) => replica.addSubtask('paint', 'Brush')],
    ])('%s writes its operations as one action', async (_, count, edit) => {
      const { replica, net } = await device(world());
      net.use(offline());
      await edit(replica);
      expect(replica.pending()).toHaveLength(count);
      expect(new Set(replica.pending().map((op) => op.action)).size).toBe(1);
    });

    test('completeOccurrence writes one action, its unchecked subtasks included', async () => {
      const { replica, net } = await device(world());
      net.use(offline());
      unwrap(await replica.setRecurrence('paint', everyMonday, ctx));
      const brush = await replica.addSubtask('paint', 'Brush');
      if (!brush.ok) throw new Error('expected ok');
      await replica.setSubtaskField(brush.id, 'checked', true);
      const before = replica.pending().length;
      unwrap(await replica.completeOccurrence('paint', 'completed', ctx));
      const ops = replica.pending().slice(before);
      expect(ops.map((op) => op.content?.field)).toEqual(['schedule', 'occurrence', 'outcome', 'checked']);
      expect(new Set(ops.map((op) => op.action)).size).toBe(1);
      expectChain(changes(replica, 'paint', 'checked'));
      expectChain(changes(replica, 'paint', 'schedule'));
    });
  });

  describe('folding a duplicate link', () => {
    /** Bob already linked the tasks as L0; the server refuses alice's `localId` for it. */
    async function linkedByBob(store?: ReplicaStore) {
      const server = world();
      /** The links the replica said it kept, though the user had removed theirs. */
      const kept: string[] = [];
      const { replica, net } = await device(server, { ...(store === undefined ? {} : { store }), onLinkKept: (id) => kept.push(id) });
      server.seed(createLink('L0', 'paint', 'fence', at(10, 'b'), bob), setField('link', 'L0', 'reason', 'Old reason', at(11, 'b'), bob));
      server.reject = (op) =>
        op.record.type !== 'link' || op.record.id === 'L0'
          ? undefined
          : op.meta?.kind === 'createLink'
            ? { code: 'duplicate-link', existingLinkId: 'L0' }
            : { code: 'not-found' };
      return { server, replica, net, kept };
    }
    const mine = (replica: Replica, field: string): HistoryEntry[] =>
      changes(replica, 'paint', field).filter((e) => e.authorId === alice && e.recordId === 'L0');

    test('re-issued values keep their action, and only the first of each field replaces nothing', async () => {
      const { replica } = await linkedByBob();
      const added = await replica.addLink('paint', 'fence', 'soft', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      await replica.setLinkField(added.id, 'reason', 'Need the color');
      const before = replica.pending();
      await replica.sync();

      const reasons = mine(replica, 'reason');
      expectChain(reasons);
      expectChain(mine(replica, 'kind'));
      expect(reasons.map((e) => e.action)).toEqual([before[0]?.action, before.at(-1)?.action]);
      expect(mine(replica, 'kind').map((e) => e.action)).toEqual([before[0]?.action]);
      expect(before.map((op) => op.id)).not.toContain(reasons[0]?.opId);
      // What came before the fold is known by its new ID.
      await replica.setLinkField('L0', 'reason', 'typed', { basedOn: { reason: before.at(-1)?.id ?? null } });
      expect(last(mine(replica, 'reason')).replaces).toBe(reasons[1]?.opId);
    });

    describe("removing one's own link", () => {
      /** Checks that bob's link is there as he made it, and nothing of alice's is left. */
      async function expectOnlyBobs(replica: Replica, store: ReplicaStore) {
        expect([...replica.state().links.values()].map((l) => [l.id, l.reason])).toEqual([['L0', 'Old reason']]);
        expect(mine(replica, 'reason')).toEqual([]);
        expect(mine(replica, 'kind')).toEqual([]);
        expect(replica.pending()).toEqual([]);
        expect(replica.rejected()).toEqual([]);
        expect((await store.load())?.pending).toEqual([]);
      }

      test('before the sync that would merge it: the existing link stays as it was, and is reported kept', async () => {
        const store = new MemoryStore();
        const { replica, kept } = await linkedByBob(store);
        const added = await replica.addLink('paint', 'fence', 'soft', 'Need color');
        if (!added.ok) throw new Error('expected ok');
        await replica.removeLink(added.id);
        await replica.sync();
        await expectOnlyBobs(replica, store);
        expect(kept).toEqual(['L0']);
      });

      test.each<'putPending' | 'removePending'>(['putPending', 'removePending'])('during %s of the merge: likewise', async (method) => {
        const store = new MemoryStore();
        const { replica, kept } = await linkedByBob(store);
        const added = await replica.addLink('paint', 'fence', 'soft', 'Need color');
        if (!added.ok) throw new Error('expected ok');
        const write = (store[method] as (arg: unknown) => Promise<void>).bind(store);
        let removed: Promise<unknown> | null = null;
        (store as unknown as Record<string, (arg: unknown) => Promise<void>>)[method] = async (arg) => {
          if (removed === null) {
            removed = Promise.resolve(); // The removal's own write mustn't start another.
            removed = replica.removeLink(added.id);
            await removed;
          }
          await write(arg);
        };
        await replica.sync();
        await replica.sync();
        await expectOnlyBobs(replica, store);
        expect(kept).toEqual(['L0']);
      });

      test('held for Undo while it merges: the existing link stays as it was once the removal is applied', async () => {
        const store = new MemoryStore();
        const { replica, kept } = await linkedByBob(store);
        const added = await replica.addLink('paint', 'fence', 'soft', 'Need color');
        if (!added.ok) throw new Error('expected ok');
        await replica.removeLink(added.id, { action: replica.newAction() });
        await replica.sync();
        expect(kept).toEqual([]);
        await replica.applyHeld();
        await replica.sync();
        await expectOnlyBobs(replica, store);
        expect(kept).toEqual(['L0']);
      });

      test('held after a merge failed halfway: the existing link stays as it was once the removal is applied', async () => {
        const store = new MemoryStore();
        const { replica, kept } = await linkedByBob(store);
        const added = await replica.addLink('paint', 'fence', 'soft', 'Need color');
        if (!added.ok) throw new Error('expected ok');
        vi.spyOn(store, 'removePending').mockRejectedValueOnce(new Error('store-failed'));
        await expect(replica.sync()).rejects.toThrow('store-failed');
        await replica.removeLink(added.id, { action: replica.newAction() });
        await replica.sync();
        expect(kept).toEqual([]);
        await replica.applyHeld();
        await replica.sync();
        await expectOnlyBobs(replica, store);
        expect(kept).toEqual(['L0']);
      });

      test('held, then undone: the link is merged with its kind and reason, and nothing is reported', async () => {
        const store = new MemoryStore();
        const { server, replica, kept } = await linkedByBob(store);
        const stop = replica.startLive();
        const added = await replica.addLink('paint', 'fence', 'soft', 'Need color');
        if (!added.ok) throw new Error('expected ok');
        await replica.removeLink(added.id, { action: replica.newAction() });
        await replica.sync();
        await replica.undoHeld();
        // Without anything else to start a sync.
        await vi.waitFor(() => {
          expect(server.entries.some((e) => e.kind === 'op' && e.op.record.id === 'L0' && e.op.content?.value === 'Need color')).toBe(true);
        });
        await replica.sync();
        expect([...replica.state().links.values()].map((l) => [l.id, l.kind, l.reason])).toEqual([['L0', 'soft', 'Need color']]);
        expect(replica.pending()).toEqual([]);
        expect(kept).toEqual([]);
        stop();
      });
    });

    test('an edit held during the fold names the re-issued operation', async () => {
      const { replica } = await linkedByBob();
      const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      const action = replica.newAction();
      await replica.setLinkField(added.id, 'reason', 'Need the color', { action });
      await replica.sync();
      await replica.applyHeld();

      expect(mine(replica, 'reason')).toHaveLength(2);
      expectChain(mine(replica, 'reason'));
      expect(last(mine(replica, 'reason')).action).toBe(action);
    });

    test.each<'putPending' | 'removePending'>(['putPending', 'removePending'])('a save made during %s of the fold replaces the held save of the same typing', async (method) => {
      const store = new MemoryStore();
      const { replica } = await linkedByBob(store);
      const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      const options = { action: replica.newAction(), basedOn: { reason: replica.writer({ type: 'link', id: added.id }, 'reason') } };
      await replica.setLinkField(added.id, 'reason', 'save 1', options);
      const edits: Promise<unknown>[] = [];
      const write = (store[method] as (arg: unknown) => Promise<void>).bind(store);
      (store as unknown as Record<string, (arg: unknown) => Promise<void>>)[method] = (arg) => {
        if (edits.length === 0) {
          edits.push(Promise.resolve()); // The edit's own write mustn't start another.
          edits.push(replica.setLinkField(added.id, 'reason', 'save 2', options));
        }
        return write(arg);
      };
      await replica.sync();
      expect((await Promise.all(edits))[1]).toEqual({ ok: true, value: undefined });
      await replica.applyHeld();

      const reasons = mine(replica, 'reason');
      expect(reasons.map((e) => (e.change as { value: unknown }).value)).toEqual(['Need color', 'save 1', 'save 2']);
      expectChain(reasons);
    });

    /** Makes the next call of a store write fail, once. */
    const failOnce = (store: MemoryStore, method: 'putPending' | 'removePending'): void => {
      const write = store[method].bind(store);
      (store as unknown as Record<string, () => Promise<void>>)[method] = () => {
        (store as unknown as Record<string, unknown>)[method] = write;
        return Promise.reject(new Error('store-full'));
      };
    };

    test.each<'putPending' | 'removePending'>(['putPending', 'removePending'])("a fold whose %s failed once doesn't bring the link back after it's removed", async (method) => {
      const store = new MemoryStore();
      const { server, replica } = await linkedByBob(store);
      // Refused only while L0 is there, as the real server decides.
      const refuse = server.reject;
      server.reject = (op) =>
        op.meta?.kind === 'createLink' && server.entries.some((e) => e.kind === 'op' && e.op.record.id === 'L0' && e.op.meta?.kind === 'removeLink') ? undefined : refuse?.(op);
      const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      failOnce(store, method);
      await expect(replica.sync()).rejects.toThrow('store-full');

      await replica.sync();
      expect(mine(replica, 'reason')).toHaveLength(1);
      expect(await replica.removeLink('L0')).toEqual({ ok: true, value: undefined });
      await replica.sync();

      const restarted = await Replica.open({ store, transport: server.transport(alice), userId: alice, deviceId: 'phone' });
      await restarted.sync();
      expect([...restarted.state().links.keys()]).toEqual([]);
      expect(restarted.rejected()).toEqual([]);
      expect((await store.load())?.pending).toEqual([]);
    });

    describe.each<'putPending' | 'removePending'>(['putPending', 'removePending'])('while a fold keeps failing at %s', (method) => {
      /** A sync has failed to fold alice's link; `recover` makes the store work again. `held` is made before that. */
      async function failingFold(held?: (replica: Replica) => Promise<unknown>) {
        const store = new MemoryStore();
        const { server, replica } = await linkedByBob(store);
        const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
        if (!added.ok) throw new Error('expected ok');
        await held?.(replica);
        const removePending = store.removePending.bind(store);
        const putPending = store.putPending.bind(store);
        const originals = new Set(replica.pending().map((op) => op.id));
        if (method === 'putPending') store.putPending = (ops) => (ops.some((op) => op.record.id === 'L0') ? Promise.reject(new Error('store-full')) : putPending(ops));
        else store.removePending = (id) => (originals.has(id) ? Promise.reject(new Error('store-full')) : removePending(id));
        await expect(replica.sync()).rejects.toThrow('store-full');
        let calls = 0;
        replica.onChange(() => (calls += 1));
        return {
          server,
          replica,
          linkId: added.id,
          calls: () => calls,
          /** The store works again: the fold completes, and nothing is left or refused. */
          recover: async () => {
            await expect(replica.sync()).rejects.toThrow('store-full');
            expect([replica.status(), replica.statusReason()]).toEqual(['stuck', 'unknown']);
            store.putPending = putPending;
            store.removePending = removePending;
            await replica.sync();
            expect(replica.status()).toBe('ok');
            expect([...replica.state().links.keys()]).toEqual(['L0']);
            expect(replica.pending()).toEqual([]);
            expect(replica.rejected()).toEqual([]);
            expect((await store.load())?.pending).toEqual([]);
            expectChain(mine(replica, 'reason'));
          },
        };
      }
      const sentTitles = (server: FakeServer, title: string) => server.entries.filter((e) => e.kind === 'op' && e.op.content?.value === title);

      test('an unrelated edit is kept and shown, and syncs once', async () => {
        const { server, replica, calls, recover } = await failingFold();
        unwrap(await replica.createTask('inbox', 'Milk'));
        expect(titles(replica).filter((title) => title === 'Milk')).toHaveLength(1);
        expect(calls()).toBe(1);
        await recover();
        expect(sentTitles(server, 'Milk')).toHaveLength(1);
      });

      test('applying the held group works and tells listeners', async () => {
        const { server, replica, calls, recover } = await failingFold((r) => r.createTask('inbox', 'Milk', '', { action: r.newAction() }));
        await replica.applyHeld();
        expect(replica.heldAction()).toBeNull();
        expect(calls()).toBe(1);
        expect(titles(replica).filter((title) => title === 'Milk')).toHaveLength(1);
        await recover();
        expect(sentTitles(server, 'Milk')).toHaveLength(1);
      });

      test('an edit that applies the held group first is kept, and so is the group', async () => {
        const { server, replica, calls, recover } = await failingFold((r) => r.createTask('inbox', 'Milk', '', { action: r.newAction() }));
        unwrap(await replica.createTask('inbox', 'Bread'));
        expect(calls()).toBe(1);
        expect(titles(replica).filter((title) => title === 'Milk' || title === 'Bread')).toEqual(['Milk', 'Bread']);
        await recover();
        expect(sentTitles(server, 'Milk')).toHaveLength(1);
        expect(sentTitles(server, 'Bread')).toHaveLength(1);
      });

      test('an edit of the folded link itself is kept, and folded with the rest', async () => {
        const { server, replica, linkId, recover } = await failingFold();
        unwrap(await replica.setLinkField(linkId, 'reason', 'Need the color'));
        expect(replica.state().links.get(linkId)?.reason).toBe('Need the color');
        await recover();
        expect(mine(replica, 'reason')).toHaveLength(2);
        expect(sentTitles(server, 'Need the color')).toHaveLength(1);
      });
    });

    test('an edit made after a fold failed to store its copies names one that was stored', async () => {
      const store = new MemoryStore();
      const { replica } = await linkedByBob(store);
      const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      const base = replica.writer({ type: 'link', id: added.id }, 'reason');
      failOnce(store, 'putPending');
      await expect(replica.sync()).rejects.toThrow('store-full');

      await replica.setLinkField(added.id, 'reason', 'Need the color', { basedOn: { reason: base } });
      await replica.sync();
      expect(mine(replica, 'reason')).toHaveLength(2);
      expectChain(mine(replica, 'reason'));
      expect(replica.pending()).toEqual([]);
      expect(replica.rejected()).toEqual([]);
    });

    test.each<'putPending' | 'removePending'>(['putPending', 'removePending'])('the link can still be edited while the fold waits on %s, with another edit being stored', async (method) => {
      const store = new MemoryStore();
      const { replica } = await linkedByBob(store);
      const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      const write = (store[method] as (arg: unknown) => Promise<void>).bind(store);
      const edits: Promise<unknown>[] = [];
      (store as unknown as Record<string, (arg: unknown) => Promise<void>>)[method] = (arg) => {
        (store as unknown as Record<string, unknown>)[method] = write;
        edits.push(replica.setTaskField('paint', 'notes', 'unrelated'), replica.setLinkField(added.id, 'reason', 'Need the color'));
        return write(arg);
      };
      await replica.sync();
      expect(await Promise.all(edits)).toEqual([{ ok: true, value: undefined }, { ok: true, value: undefined }]);
      await replica.sync();
      expect(mine(replica, 'reason')).toHaveLength(2);
      expectChain(mine(replica, 'reason'));
      expect(replica.rejected()).toEqual([]);
      expect((await store.load())?.pending).toEqual([]);
    });

    test('an edit stored while the fold is storing the copies is folded without copying the others again', async () => {
      const store = new MemoryStore();
      const { replica } = await linkedByBob(store);
      const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      const putPending = store.putPending.bind(store);
      let editing = false;
      store.putPending = async (ops) => {
        await putPending(ops);
        if (editing) return;
        editing = true;
        // Finishes while the fold waits for this write.
        await replica.setLinkField(added.id, 'reason', 'Need the color');
      };
      await replica.sync();
      await replica.sync();

      const reasons = mine(replica, 'reason');
      expect(reasons.map((e) => (e.change as { value: unknown }).value)).toEqual(['Need color', 'Need the color']);
      expectChain(reasons);
      expect(replica.pending()).toEqual([]);
      expect((await store.load())?.pending).toEqual([]);
    });

    test('an edit made while the fold is dropping the originals names the re-issued operation', async () => {
      const store = new MemoryStore();
      const { replica } = await linkedByBob(store);
      const added = await replica.addLink('paint', 'fence', 'hard', 'Need color');
      if (!added.ok) throw new Error('expected ok');
      const removePending = store.removePending.bind(store);
      const edits: Promise<unknown>[] = [];
      store.removePending = (id) => {
        // The link still shows, so it can still be edited.
        if (edits.length === 0) edits.push(replica.setLinkField(added.id, 'reason', 'Need the color'));
        return removePending(id);
      };
      await replica.sync();
      expect(await Promise.all(edits)).toEqual([{ ok: true, value: undefined }]);

      expect(mine(replica, 'reason')).toHaveLength(2);
      expectChain(mine(replica, 'reason'));
    });
  });

  test("an edit made right after Undo doesn't name an operation being undone", async () => {
    const { replica, net } = await device(world());
    net.use(offline());
    const seeded = last(changes(replica, 'paint', 'title')).opId;
    const action = replica.newAction();
    await replica.setTaskField('paint', 'title', 'undone', { action });
    const undone = replica.writer({ type: 'task', id: 'paint' }, 'title');
    const storing = replica.setTaskField('paint', 'title', 'undone while being stored', { action });
    const undoing = replica.undoHeld();
    const editing = replica.setTaskField('paint', 'title', 'kept');
    // An editor that started from the undone value replaces what that value had replaced.
    const typing = replica.setTaskField('paint', 'title', 'typed', { basedOn: { title: undone } });
    await Promise.all([storing, undoing, editing, typing]);

    const titles = changes(replica, 'paint', 'title').slice(1);
    expect(titles.map((e) => (e.change as { value: unknown }).value)).toEqual(['kept', 'typed']);
    expectChain(titles, seeded);
  });

  test('an edit after an Undo that failed names the operation that is still held', async () => {
    const store = new MemoryStore();
    const { replica } = await device(world(), { store });
    await replica.setTaskField('paint', 'title', 'held', { action: replica.newAction() });
    store.dropHeld = () => Promise.reject(new Error('store-full'));
    await expect(replica.undoHeld()).rejects.toThrow('store-full');
    await replica.setTaskField('paint', 'title', 'next');
    expectChain(changes(replica, 'paint', 'title').slice(1), changes(replica, 'paint', 'title')[0]?.opId ?? null);
  });

  test.each([
    ['both fail, and a third works', [false, false], true],
    ['only the first fails', [false, true], false],
    ['only the second fails', [true, false], false],
  ])("Undo asked for twice at once: %s; an edit after doesn't name what was undone", async (_, answers, third) => {
    const store = new MemoryStore();
    const { replica, net } = await device(world(), { store });
    net.use(offline());
    const seeded = last(changes(replica, 'paint', 'title')).opId;
    await replica.setTaskField('paint', 'title', 'held', { action: replica.newAction() });
    const dropHeld = store.dropHeld.bind(store);
    const left = [...answers];
    store.dropHeld = () => (left.shift() === false ? Promise.reject(new Error('store-full')) : dropHeld());
    const undos = await Promise.allSettled([replica.undoHeld(), replica.undoHeld()]);
    expect(undos.map((undo) => undo.status === 'fulfilled')).toEqual(answers);

    await Promise.all([...(third ? [replica.undoHeld()] : []), replica.setTaskField('paint', 'title', 'kept')]);
    const titles = changes(replica, 'paint', 'title').slice(1);
    expect(titles.map((e) => (e.change as { value: unknown }).value)).toEqual(['kept']);
    expectChain(titles, seeded);
  });

  test("an edit right after retrying an Undo that failed doesn't name the operation being undone", async () => {
    const store = new MemoryStore();
    const { replica, net } = await device(world(), { store });
    net.use(offline());
    const seeded = last(changes(replica, 'paint', 'title')).opId;
    await replica.setTaskField('paint', 'title', 'held', { action: replica.newAction() });
    const dropHeld = store.dropHeld.bind(store);
    store.dropHeld = () => Promise.reject(new Error('store-full'));
    await expect(replica.undoHeld()).rejects.toThrow('store-full');
    store.dropHeld = dropHeld;

    await Promise.all([replica.undoHeld(), replica.setTaskField('paint', 'title', 'kept')]);
    const titles = changes(replica, 'paint', 'title').slice(1);
    expect(titles.map((e) => (e.change as { value: unknown }).value)).toEqual(['kept']);
    expectChain(titles, seeded);
  });

  test("edits an Undo doesn't take back are still named", async () => {
    const { replica, net } = await device(world());
    net.use(offline());
    const seeded = last(changes(replica, 'paint', 'title')).opId;
    // The plain edit applies the held one, so there's nothing left to undo.
    const held = replica.setTaskField('paint', 'title', 'applied', { action: replica.newAction() });
    const plain = replica.setTaskField('paint', 'title', 'plain');
    const undoing = replica.undoHeld();
    await Promise.all([held, plain, undoing, replica.setTaskField('paint', 'title', 'last')]);
    const titles = changes(replica, 'paint', 'title').slice(1);
    expect(titles).toHaveLength(3);
    expectChain(titles, seeded);
  });

  test('a move someone else made is the one the next move replaces', async () => {
    const server = world();
    const { replica } = await device(server);
    const garden = unwrap(await replica.createList('Garden'));
    const theirs = moveTask('paint', garden, at(30, 'b'), bob);
    server.seed(theirs);
    await replica.sync();
    await replica.moveTask('paint', 'inbox');
    expect(last(changes(replica, 'paint', 'moveTask')).replaces).toBe(theirs.id);
  });
});

describe('userPending', () => {
  test('counts an edit still being stored, but not a held one', async () => {
    const store = new MemoryStore();
    const { replica } = await device(world(), { store, transport: offline() });
    const putPending = store.putPending.bind(store);
    let land!: () => void;
    const landing = new Promise<void>((resolve) => (land = resolve));
    store.putPending = async (ops) => {
      await landing;
      await putPending(ops);
    };
    const saving = replica.createList('House');
    expect(replica.userPending()).toHaveLength(2);
    expect(replica.pending()).toEqual([]);
    land();
    await saving;
    expect(replica.userPending()).toHaveLength(2);

    const holding = replica.createList('Garden', { action: replica.newAction() });
    expect(replica.userPending()).toHaveLength(2);
    await holding;
    expect(replica.userPending()).toHaveLength(2);
  });
});

test('text that cannot be stored is removed before it is sent', async () => {
  const server = world();
  const { replica } = await device(server);
  const created = await replica.createTask('inbox', 'Sand\u0000 door', 'first\ud83d\nsecond');
  expect(created.ok).toBe(true);
  const id = created.ok ? created.value : '';
  await replica.setTaskField('paint', 'title', 'Buy \u0000paint 🎨');
  expect(replica.state().tasks.get(id)?.title).toBe('Sand door');
  await replica.sync();
  const other = await device(server);
  expect(other.replica.state().tasks.get(id)).toMatchObject({ title: 'Sand door', notes: 'first\nsecond' });
  expect(other.replica.state().tasks.get('paint')?.title).toBe('Buy paint 🎨');
});
