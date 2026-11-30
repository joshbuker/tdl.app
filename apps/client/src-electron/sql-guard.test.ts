import { constants, DatabaseSync } from 'node:sqlite';
import { openDeviceStore, type SqlDriver } from '@tdl/device-store';
import { nodeSqliteDriver } from '@tdl/device-store/node';
import { describe, expect, test } from 'vitest';
import { describeReplicaStore } from '../../../packages/device-store/test/store-contract.ts';
import { checkSql, guardConnection, sqlAuthorizer } from './sql-guard.ts';

describe('checkSql', () => {
  test.each([
    "attach database '/tmp/x' as x",
    " /* x */ ATTACH '/tmp/x' AS x",
    "-- comment\n  Attach '/tmp/x' as x",
    'detach x',
    "vacuum into '/tmp/x'",
    'VACUUM',
    'pragma journal_mode = off',
    'PRAGMA main.user_version = 3',
    "SELECT * FROM pragma_table_info('tasks')",
    "SELECT 1; ATTACH '/tmp/x' AS x",
    "EXPLAIN ATTACH '/tmp/x' AS x",
  ])('%s throws forbidden-sql', (sql) => {
    expect(() => {
      checkSql(sql);
    }).toThrow('forbidden-sql');
  });

  test.each([
    'SELECT 1',
    "SELECT 'attach' AS word",
    'SELECT "vacuum" FROM t',
    "INSERT INTO t (title) VALUES ('PRAGMA; ATTACH x')",
    '/* attach */ SELECT 1 -- vacuum',
    'CREATE TABLE IF NOT EXISTS __migrations (tag TEXT PRIMARY KEY)',
  ])('%s passes', (sql) => {
    expect(() => {
      checkSql(sql);
    }).not.toThrow();
  });
});

describe('sqlAuthorizer', () => {
  const driver = () =>
    nodeSqliteDriver(':memory:', { onOpen: (db) => db.setAuthorizer(sqlAuthorizer(constants)) });

  test.each([
    "ATTACH DATABASE '/tmp/tdl-never' AS x",
    "VACUUM INTO '/tmp/tdl-never'",
    'PRAGMA user_version',
    "SELECT * FROM pragma_table_info('t')",
  ])('SQLite itself refuses %s', async (sql) => {
    await expect(driver().exec(sql, [], 'run')).rejects.toThrow(
      /not authorized|authorization denied/,
    );
  });

  test('allows ordinary statements and transactions', async () => {
    const d = driver();
    await d.batch([
      { sql: 'CREATE TABLE t (x)', params: [], method: 'run' },
      { sql: 'INSERT INTO t (x) VALUES (?)', params: [1], method: 'run' },
    ]);
    expect((await d.exec('SELECT x FROM t', [], 'values')).rows).toEqual([[1]]);
  });
});

/** The desktop's database as the window reaches it: every statement checked, then SQLite's authorizer. */
function guardedDriver(): SqlDriver {
  const inner = nodeSqliteDriver(':memory:', { onOpen: guardConnection });
  return {
    exec: (sql, params, method) => {
      checkSql(sql);
      return inner.exec(sql, params, method);
    },
    batch: (queries) => {
      for (const query of queries) checkSql(query.sql);
      return inner.batch(queries);
    },
  };
}

describeReplicaStore(
  'SQLite store behind the SQL guard',
  async () => (await openDeviceStore(guardedDriver())).replicaStore,
);

describe('guardConnection', () => {
  test('turns on secure delete and SQLite defensive mode, then installs the authorizer', () => {
    const calls: unknown[] = [];
    guardConnection({
      exec: (sql) => calls.push(['exec', sql]),
      enableDefensive: (active) => calls.push(['defensive', active]),
      setAuthorizer: (callback) =>
        calls.push(['authorizer', callback?.(constants.SQLITE_ATTACH, null, null, null, null)]),
    });
    expect(calls).toEqual([
      ['exec', 'PRAGMA secure_delete = ON'],
      ['defensive', true],
      ['authorizer', constants.SQLITE_DENY],
    ]);
  });

  test('a real connection has secure delete on, so deleted rows are overwritten', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA secure_delete = OFF'); // some SQLite builds default it to on
    guardConnection(db);
    db.setAuthorizer(null); // the authorizer refuses PRAGMA, including reading one
    expect(db.prepare('PRAGMA secure_delete').get()).toEqual({ secure_delete: 1 });
    db.close();
  });

  test('a real connection refuses ATTACH', async () => {
    const d = nodeSqliteDriver(':memory:', { onOpen: guardConnection });
    await expect(d.exec("ATTACH DATABASE ':memory:' AS x", [], 'run')).rejects.toThrow(
      /not authorized/,
    );
  });
});
