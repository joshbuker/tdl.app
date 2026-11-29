import type { SqlDriver } from '@tdl/device-store';
import { describe, expect, test } from 'vitest';
import { IPC } from './ipc-channels.ts';
import { registerIpc, type IpcMainLike } from './ipc.ts';
import { openStorage } from './storage.ts';
import type { IpcEventLike } from './trusted-sender.ts';
import type { TokenStore } from './token-store.ts';

type Listener = (event: IpcEventLike, ...args: unknown[]) => unknown;

function setup(options: { trusted?: boolean; driver?: SqlDriver } = {}) {
  const trusted = options.trusted ?? true;
  const handlers = new Map<string, Listener>();
  const ipcMain: IpcMainLike = {
    handle(channel, listener) {
      handlers.set(channel, listener);
    },
  };
  const driverCalls: unknown[] = [];
  const driver: SqlDriver = {
    exec(sql, params, method) {
      driverCalls.push({ sql, params, method });
      return Promise.resolve({ rows: [[1]] });
    },
    batch(queries) {
      driverCalls.push(queries);
      return Promise.resolve(queries.map(() => ({ rows: [] })));
    },
  };
  let saved: string | null = 'stored';
  const token: TokenStore = {
    load: () => Promise.resolve(saved),
    save: (t) => {
      saved = t;
      return Promise.resolve();
    },
  };
  const event: IpcEventLike = { sender: {}, senderFrame: { url: 'tdl://app/' } };
  registerIpc(ipcMain, {
    driver: options.driver ?? driver,
    token,
    isTrustedSender: (e) => trusted && e === event,
  });
  const invoke = async (channel: string, ...args: unknown[]): Promise<unknown> => {
    const listener = handlers.get(channel);
    if (!listener) throw new Error(`no handler for ${channel}`);
    return await listener(event, ...args);
  };
  return { handlers, invoke, driverCalls, saved: () => saved };
}

describe('registerIpc', () => {
  test('registers a handler for every channel', () => {
    expect([...setup().handlers.keys()].sort()).toEqual(Object.values(IPC).sort());
  });

  test('a call the sender check accepts reaches the driver', async () => {
    const { invoke, driverCalls } = setup();
    expect(await invoke(IPC.dbExec, 'SELECT ?', [1], 'values')).toEqual({ rows: [[1]] });
    expect(driverCalls).toEqual([{ sql: 'SELECT ?', params: [1], method: 'values' }]);
    await invoke(IPC.dbBatch, [{ sql: 'SELECT 1', params: [], method: 'run' }]);
    expect(driverCalls).toHaveLength(2);
  });

  test.each([
    [IPC.dbExec, ['SELECT 1', [], 'run']],
    [IPC.dbBatch, [[{ sql: 'SELECT 1', params: [], method: 'run' }]]],
    [IPC.tokenLoad, []],
    [IPC.tokenSave, ['t']],
  ] as const)('%s from a refused sender rejects untrusted-sender', async (channel, args) => {
    const { invoke, driverCalls, saved } = setup({ trusted: false });
    await expect(invoke(channel, ...args)).rejects.toThrow('untrusted-sender');
    expect(driverCalls).toEqual([]);
    expect(saved()).toBe('stored');
  });

  test.each([
    ['an unknown method', ['SELECT 1', [], 'drop']],
    ['SQL that is not a string', [42, [], 'run']],
    ['params that are not an array', ['SELECT 1', 'x', 'run']],
    ['an extra argument', ['SELECT 1', [], 'run', 'extra']],
  ])('tdl:db:exec with %s rejects', async (_name, args) => {
    const { invoke, driverCalls } = setup();
    await expect(invoke(IPC.dbExec, ...args)).rejects.toThrow('invalid-arguments');
    expect(driverCalls).toEqual([]);
  });

  test('tdl:db:batch with a malformed query rejects', async () => {
    const { invoke, driverCalls } = setup();
    await expect(
      invoke(IPC.dbBatch, [{ sql: 'SELECT 1', params: [], method: 'drop' }]),
    ).rejects.toThrow('invalid-arguments');
    await expect(invoke(IPC.dbBatch, 'SELECT 1')).rejects.toThrow('invalid-arguments');
    expect(driverCalls).toEqual([]);
  });

  test('ATTACH through tdl:db:exec rejects forbidden-sql, and the driver is not called', async () => {
    const { invoke, driverCalls } = setup();
    await expect(invoke(IPC.dbExec, "ATTACH DATABASE '/tmp/x' AS x", [], 'run')).rejects.toThrow(
      'forbidden-sql',
    );
    expect(driverCalls).toEqual([]);
  });

  test('ATTACH inside a tdl:db:batch rejects forbidden-sql, and the driver is not called', async () => {
    const { invoke, driverCalls } = setup();
    await expect(
      invoke(IPC.dbBatch, [
        { sql: 'SELECT 1', params: [], method: 'run' },
        { sql: "ATTACH DATABASE '/tmp/x' AS x", params: [], method: 'run' },
      ]),
    ).rejects.toThrow('forbidden-sql');
    expect(driverCalls).toEqual([]);
  });

  test('the token channels load and save through the token store', async () => {
    const { invoke, saved } = setup();
    expect(await invoke(IPC.tokenLoad)).toBe('stored');
    await invoke(IPC.tokenSave, 'new');
    expect(saved()).toBe('new');
    await invoke(IPC.tokenSave, null);
    expect(saved()).toBeNull();
    await expect(invoke(IPC.tokenSave, 42)).rejects.toThrow('invalid-arguments');
    await expect(invoke(IPC.tokenLoad, 'x')).rejects.toThrow('invalid-arguments');
  });

  describe('when the database could not be opened', () => {
    const unavailable = () =>
      openStorage(() => {
        throw new Error('SQLITE_CANTOPEN: unable to open database file');
      }).driver;

    test.each([
      [IPC.dbExec, ['SELECT 1', [], 'run']],
      [IPC.dbBatch, [[{ sql: 'SELECT 1', params: [], method: 'run' }]]],
    ] as const)('%s rejects storage-unavailable', async (channel, args) => {
      const { invoke } = setup({ driver: unavailable() });
      await expect(invoke(channel, ...args)).rejects.toThrow('storage-unavailable');
    });

    test('the sender check still comes first', async () => {
      const { invoke } = setup({ trusted: false, driver: unavailable() });
      await expect(invoke(IPC.dbExec, 'SELECT 1', [], 'run')).rejects.toThrow('untrusted-sender');
    });

    test('the token channels still work', async () => {
      const { invoke } = setup({ driver: unavailable() });
      expect(await invoke(IPC.tokenLoad)).toBe('stored');
    });
  });
});
