import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEVICE_KEY_PREFIX, MemoryStore, Replica, type PullPage, type RejectedOp } from '@tdl/sync';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { openDeviceStore } from '../src/index.ts';
import { migrate } from '../src/migrate.ts';
import { nodeSqliteDriver } from '../src/node-driver.ts';
import { checkColumns } from './check-columns.ts';
import { describeReplicaStore, ops } from './store-contract.ts';

describeReplicaStore('MemoryStore', () => Promise.resolve(new MemoryStore()));
describeReplicaStore('SQLite store', async () => (await openDeviceStore(nodeSqliteDriver(':memory:', { onPrepare: checkColumns }))).replicaStore);

describe('SQLite store', () => {
  const dirs: string[] = [];
  const tempFile = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'tdl-device-store-'));
    dirs.push(dir);
    return join(dir, 'replica.sqlite');
  };

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  test('after loading a stored replica, the first write goes straight to storage', async () => {
    // A write made as the page goes away must start at once, without a query before it.
    const path = tempFile();
    const first = nodeSqliteDriver(path);
    await (await openDeviceStore(first)).replicaStore.init('user-1', 'device-1');
    first.close();

    const statements: string[] = [];
    const { replicaStore } = await openDeviceStore(nodeSqliteDriver(path, { onPrepare: (_s, sql) => statements.push(sql) }));
    await replicaStore.load();
    statements.length = 0;
    await replicaStore.putPending([ops.createList('b')]);

    expect(statements.map((sql) => sql.split(' ')[0]?.toLowerCase())).toEqual(['insert']);
  });

  test('closing a replica waits for a purge in progress, so it never reaches the next user', async () => {
    const driver = nodeSqliteDriver();
    // The purge's delete waits, once what to drop has been read.
    let purgeTo: number | null = 91;
    let waiting: (() => void) | null = null;
    const { replicaStore } = await openDeviceStore({
      exec: (sql, params, method) => driver.exec(sql, params, method),
      batch: async (queries) => {
        if (purgeTo !== null && queries.some(({ params }) => params.includes(purgeTo))) {
          purgeTo = null;
          await new Promise<void>((resolve) => {
            waiting = resolve;
          });
        }
        return driver.batch(queries);
      },
    });
    const page: PullPage = { entries: [{ kind: 'purge', id: 91, record: { type: 'list', id: 'a' } }], cursor: 91, more: false };
    const replica = await Replica.open({
      store: replicaStore,
      userId: 'alice',
      deviceId: 'phone',
      transport: { push: () => Promise.resolve([]), pull: () => Promise.resolve(page), subscribe: () => () => undefined, serverVersion: () => null },
    });
    const syncing = replica.sync();
    await vi.waitFor(() => {
      expect(waiting).not.toBeNull();
    });

    let closed = false;
    const closing = replica.close().then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(closed).toBe(false);
    (waiting as (() => void) | null)?.();
    await closing;
    await replicaStore.wipe();
    await replicaStore.init('bob', 'phone-2');
    await syncing;

    expect(await replicaStore.load()).toMatchObject({ userId: 'bob', cursor: 0 });
    driver.close();
  });

  test('a reopened store loads everything written before', async () => {
    const path = tempFile();
    const first = nodeSqliteDriver(path);
    const { replicaStore, keyValue } = await openDeviceStore(first);
    const confirmed = ops.confirmed(ops.createList('a'), 1);
    const pending = ops.createList('b');
    const rejected: RejectedOp = {
      op: ops.setTitle('list', 'a', ''),
      code: 'invalid',
      errors: [{ field: 'title', code: 'required' }],
      at: '2026-11-13T10:00:00.000Z',
    };
    const unknown = { id: 2, kind: 'merge', from: 'a', to: 'b' };
    await replicaStore.init('user-1', 'device-1');
    await replicaStore.appendConfirmed([confirmed], 1);
    await replicaStore.putUnknown([unknown], 2);
    await replicaStore.putPending([pending]);
    const held = ops.setTitle('list', 'a', 'Home');
    await replicaStore.putHeld('action-1', [held]);
    await replicaStore.putRejected(rejected);
    await keyValue.set('session', { expiresAt: '2026-12-01T00:00:00.000Z' });
    first.close();

    const reopened = await openDeviceStore(nodeSqliteDriver(path));
    expect(await reopened.replicaStore.load()).toEqual({
      userId: 'user-1',
      deviceId: 'device-1',
      cursor: 2,
      confirmed: [confirmed],
      pending: [pending],
      rejected: [rejected],
      unknown: [unknown],
      held: { action: 'action-1', ops: [held] },
    });
    expect(await reopened.keyValue.get('session')).toEqual({ expiresAt: '2026-12-01T00:00:00.000Z' });
  });

  test('once the store is known to be initialized, a write is one message to the database', async () => {
    // On the web each message is a round trip to the worker, and a save made as the tab closes
    // only lands if it is sent at once.
    const driver = nodeSqliteDriver();
    let messages = 0;
    const counted = {
      exec: (sql: string, params: unknown[], method: 'run' | 'all' | 'values' | 'get') => {
        messages += 1;
        return driver.exec(sql, params, method);
      },
      batch: (queries: { sql: string; params: unknown[]; method: 'run' | 'all' | 'values' | 'get' }[]) => {
        messages += 1;
        return driver.batch(queries);
      },
    };
    const { replicaStore } = await openDeviceStore(counted);
    await replicaStore.init('user-1', 'device-1');
    messages = 0;
    await replicaStore.putPending([ops.createList('a'), ops.setTitle('list', 'a', 'Home')]);
    await replicaStore.putPending([ops.createList('b')]);
    expect(messages).toBe(2);

    await replicaStore.wipe();
    await expect(replicaStore.putPending([ops.createList('c')])).rejects.toThrow('store-not-initialized');
  });

  test("putPending stores one edit's operations all or none", async () => {
    const { replicaStore } = await openDeviceStore(nodeSqliteDriver());
    await replicaStore.init('user-1', 'device-1');
    const existing = ops.createList('a');
    await replicaStore.putPending([existing]);

    // The second insert fails (its ID is already stored), so the first is rolled back too.
    await expect(replicaStore.putPending([ops.createList('b'), existing])).rejects.toThrow();
    expect((await replicaStore.load())?.pending).toEqual([existing]);
  });

  test('releasing held groups while an operation stays pending grows positions linearly', async () => {
    const driver = nodeSqliteDriver();
    const { replicaStore } = await openDeviceStore(driver);
    await replicaStore.init('user-1', 'device-1');
    await replicaStore.putPending([ops.createList('kept')]);
    for (let round = 0; round < 100; round++) {
      await replicaStore.putHeld(`action-${String(round)}`, [ops.createList(`a-${String(round)}`), ops.createList(`b-${String(round)}`)]);
      await replicaStore.releaseHeld();
    }
    const { rows } = await driver.exec('SELECT max(position) FROM pending_ops', [], 'values');
    expect((rows[0] as number[])[0]).toBeLessThan(10_000);
  });

  test('migrate twice applies nothing the second time', async () => {
    const driver = nodeSqliteDriver();
    await migrate(driver);
    const applied = await driver.exec('SELECT tag FROM __migrations', [], 'values');
    const statements: string[] = [];
    const watched = {
      exec: (sql: string, params: unknown[], method: 'run' | 'all' | 'values' | 'get') => driver.exec(sql, params, method),
      batch: (queries: { sql: string; params: unknown[]; method: 'run' | 'all' | 'values' | 'get' }[]) => {
        statements.push(...queries.map((q) => q.sql));
        return driver.batch(queries);
      },
    };
    await migrate(watched);
    expect(statements).toEqual([]);
    expect((await driver.exec('SELECT tag FROM __migrations', [], 'values')).rows).toEqual(applied.rows);
    expect(applied.rows.length).toBeGreaterThan(0);
  });

  test('a failed migration leaves nothing behind', async () => {
    const driver = nodeSqliteDriver();
    const failing = {
      exec: (sql: string, params: unknown[], method: 'run' | 'all' | 'values' | 'get') => driver.exec(sql, params, method),
      batch: (queries: { sql: string; params: unknown[]; method: 'run' | 'all' | 'values' | 'get' }[]) =>
        driver.batch([...queries, { sql: 'SELECT * FROM no_such_table', params: [], method: 'run' as const }]),
    };
    await expect(migrate(failing)).rejects.toThrow();
    expect((await driver.exec("SELECT name FROM sqlite_master WHERE name = 'replica'", [], 'values')).rows).toEqual([]);
  });
});

describe('KeyValue', () => {
  test('values round-trip, and a missing key is null', async () => {
    const { keyValue } = await openDeviceStore(nodeSqliteDriver());
    expect(await keyValue.get('missing')).toBeNull();
    await keyValue.set('settings', { theme: 'dark', zoom: 1.5, tags: ['a', null, true] });
    await keyValue.set('count', 3);
    await keyValue.set('count', 4);
    expect(await keyValue.get('settings')).toEqual({ theme: 'dark', zoom: 1.5, tags: ['a', null, true] });
    expect(await keyValue.get('count')).toBe(4);
  });

  test('clear removes every value', async () => {
    const { keyValue } = await openDeviceStore(nodeSqliteDriver());
    await keyValue.set('a', 'one');
    await keyValue.clear();
    expect(await keyValue.get('a')).toBeNull();
  });

  test('delete removes one value', async () => {
    const { keyValue } = await openDeviceStore(nodeSqliteDriver());
    await keyValue.set('a', 'one');
    await keyValue.set('b', 'two');
    await keyValue.delete('a');
    await keyValue.delete('missing');
    expect(await keyValue.get('a')).toBeNull();
    expect(await keyValue.get('b')).toBe('two');
  });

  test.each(['clear', 'wipe'] as const)("%s keeps the device's own values", async (method) => {
    const { replicaStore, keyValue } = await openDeviceStore(nodeSqliteDriver());
    await replicaStore.init('user-1', 'device-1');
    const own = `${DEVICE_KEY_PREFIX}note`;
    for (const key of [own, 'device-settings', 'DEVICE:note', 'a']) await keyValue.set(key, true);
    await (method === 'clear' ? keyValue.clear() : replicaStore.wipe());
    expect(await keyValue.get(own)).toBe(true);
    for (const key of ['device-settings', 'DEVICE:note', 'a']) expect(await keyValue.get(key)).toBeNull();
  });

  test('wipe also clears it', async () => {
    const { replicaStore, keyValue } = await openDeviceStore(nodeSqliteDriver());
    await replicaStore.init('user-1', 'device-1');
    await keyValue.set('a', 'one');
    await replicaStore.wipe();
    expect(await keyValue.get('a')).toBeNull();
  });
});
