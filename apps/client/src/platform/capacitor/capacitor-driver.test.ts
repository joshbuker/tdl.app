import { describe, expect, test, vi } from 'vitest';
import { capacitorDriver, secureDelete, type SqliteConnectionLike } from './capacitor-driver.ts';

type Call = string;

/** A connection that records its calls and answers from `answers` (by statement), or throws for `failing`. */
function fakeConnection(
  options: {
    answers?: Record<string, Record<string, unknown>[]>;
    failing?: string;
    activeAfterFailure?: boolean;
    rollbackFails?: boolean;
    delayMs?: number;
  } = {},
) {
  const calls: Call[] = [];
  const runs: { statement: string; transaction: boolean | undefined }[] = [];
  let active = false;
  const connection: SqliteConnectionLike = {
    async query(statement) {
      calls.push(`query:${statement}`);
      await new Promise((r) => setTimeout(r, options.delayMs ?? 0));
      calls.push(`done:${statement}`);
      if (statement === options.failing) throw new Error('boom');
      return { values: options.answers?.[statement] };
    },
    run(statement, _values, transaction) {
      calls.push(`run:${statement}`);
      runs.push({ statement, transaction });
      if (statement === options.failing) {
        active = options.activeAfterFailure ?? true;
        return Promise.reject(new Error('boom'));
      }
      return Promise.resolve({});
    },
    beginTransaction() {
      calls.push('begin');
      active = true;
      return Promise.resolve({});
    },
    commitTransaction() {
      calls.push('commit');
      active = false;
      return Promise.resolve({});
    },
    rollbackTransaction() {
      calls.push('rollback');
      if (options.rollbackFails) return Promise.reject(new Error('rollback failed'));
      active = false;
      return Promise.resolve({});
    },
    isTransactionActive: () => Promise.resolve({ result: active }),
  };
  return { connection, calls, runs };
}

describe('capacitor driver', () => {
  test('values returns the columns in the row object’s key order', async () => {
    const { connection } = fakeConnection({ answers: { S: [{ b: 2, a: 1 }] } });
    expect(await capacitorDriver(connection).exec('S', [], 'values')).toEqual({ rows: [[2, 1]] });
  });

  test('get returns only the first row, as an array', async () => {
    const { connection } = fakeConnection({
      answers: {
        S: [
          { b: 2, a: 1 },
          { b: 4, a: 3 },
        ],
      },
    });
    expect(await capacitorDriver(connection).exec('S', [], 'get')).toEqual({ rows: [[2, 1]] });
  });

  test('get with no row gives no rows', async () => {
    const { connection } = fakeConnection({ answers: { S: [] } });
    expect(await capacitorDriver(connection).exec('S', [], 'get')).toEqual({ rows: [] });
    const missing = fakeConnection();
    expect(await capacitorDriver(missing.connection).exec('S', [], 'get')).toEqual({ rows: [] });
  });

  test('all returns the row objects', async () => {
    const { connection } = fakeConnection({ answers: { S: [{ b: 2, a: 1 }] } });
    expect(await capacitorDriver(connection).exec('S', [], 'all')).toEqual({
      rows: [{ b: 2, a: 1 }],
    });
  });

  test('run passes transaction: false and returns no rows', async () => {
    const { connection, runs } = fakeConnection();
    expect(await capacitorDriver(connection).exec('U', [1], 'run')).toEqual({ rows: [] });
    expect(runs).toEqual([{ statement: 'U', transaction: false }]);
  });

  test('a batch runs in one transaction and commits', async () => {
    const { connection, calls, runs } = fakeConnection({ answers: { S: [{ a: 1 }] } });
    const result = await capacitorDriver(connection).batch([
      { sql: 'A', params: [], method: 'run' },
      { sql: 'S', params: [], method: 'values' },
    ]);
    expect(result).toEqual([{ rows: [] }, { rows: [[1]] }]);
    expect(calls).toEqual(['begin', 'run:A', 'query:S', 'done:S', 'commit']);
    expect(runs.every((r) => r.transaction === false)).toBe(true);
  });

  test('a batch whose second statement throws rolls back, never commits, and rethrows', async () => {
    const { connection, calls } = fakeConnection({ failing: 'B' });
    await expect(
      capacitorDriver(connection).batch([
        { sql: 'A', params: [], method: 'run' },
        { sql: 'B', params: [], method: 'run' },
        { sql: 'C', params: [], method: 'run' },
      ]),
    ).rejects.toThrow('boom');
    expect(calls).toEqual(['begin', 'run:A', 'run:B', 'rollback']);
  });

  test('it skips the rollback when the plugin has already rolled back, and still rethrows', async () => {
    const { connection, calls } = fakeConnection({ failing: 'B', activeAfterFailure: false });
    await expect(
      capacitorDriver(connection).batch([
        { sql: 'A', params: [], method: 'run' },
        { sql: 'B', params: [], method: 'run' },
      ]),
    ).rejects.toThrow('boom');
    expect(calls).not.toContain('rollback');
  });

  test('a rollback that fails does not hide the original error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { connection } = fakeConnection({ failing: 'B', rollbackFails: true });
    await expect(
      capacitorDriver(connection).batch([{ sql: 'B', params: [], method: 'run' }]),
    ).rejects.toThrow('boom');
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  test('a batch after a failed one still commits', async () => {
    const { connection, calls } = fakeConnection({ failing: 'B' });
    const driver = capacitorDriver(connection);
    await expect(driver.batch([{ sql: 'B', params: [], method: 'run' }])).rejects.toThrow('boom');
    calls.length = 0;
    await driver.batch([{ sql: 'A', params: [], method: 'run' }]);
    expect(calls).toEqual(['begin', 'run:A', 'commit']);
  });

  test('concurrent calls reach the connection one after the other', async () => {
    const { connection, calls } = fakeConnection({ delayMs: 5 });
    const driver = capacitorDriver(connection);
    await Promise.all([driver.exec('X', [], 'all'), driver.exec('Y', [], 'all')]);
    expect(calls).toEqual(['query:X', 'done:X', 'query:Y', 'done:Y']);
  });
});

describe('secureDelete', () => {
  test('turns on secure delete through query, which can run a statement that returns a row', async () => {
    const { connection, calls, runs } = fakeConnection();
    await secureDelete(connection);
    expect(calls).toEqual(['query:PRAGMA secure_delete = ON', 'done:PRAGMA secure_delete = ON']);
    expect(runs).toEqual([]);
  });
});
