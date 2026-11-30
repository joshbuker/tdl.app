import type { SqlDriver, SqlMethod } from '@tdl/device-store';

/** The part of the plugin's `SQLiteDBConnection` that the driver uses. */
export interface SqliteConnectionLike {
  query(
    statement: string,
    values?: unknown[],
  ): Promise<{ values?: Record<string, unknown>[] | undefined }>;
  run(statement: string, values?: unknown[], transaction?: boolean): Promise<unknown>;
  beginTransaction(): Promise<unknown>;
  commitTransaction(): Promise<unknown>;
  rollbackTransaction(): Promise<unknown>;
  isTransactionActive(): Promise<{ result?: boolean }>;
}

type Query = { sql: string; params: unknown[]; method: SqlMethod };

/**
 * A SqlDriver over the Capacitor SQLite plugin. The plugin's transaction belongs to the connection,
 * so calls run one at a time, in order. `run` always passes `transaction: false`: on Android a `run`
 * that opens its own transaction while ours is open fails and rolls ours back, silently losing its
 * earlier writes (plugin issue #700, fixed in PR #705 but not released as of 8.1.1). Without it,
 * writes join the open transaction and roll back with it.
 *
 * Rows arrive as objects keyed by column name, so two result columns with the same name merge
 * silently: queries must alias duplicate names.
 */
export function capacitorDriver(connection: SqliteConnectionLike): SqlDriver {
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task);
    tail = result.catch(() => undefined);
    return result;
  };

  const runOne = async ({ sql, params, method }: Query): Promise<{ rows: unknown[] }> => {
    if (method === 'run') {
      await connection.run(sql, params, false);
      return { rows: [] };
    }
    const rows = (await connection.query(sql, params)).values ?? [];
    if (method === 'all') return { rows };
    if (method === 'values') return { rows: rows.map((row) => Object.values(row)) };
    const first = rows[0];
    return { rows: first === undefined ? [] : [Object.values(first)] };
  };

  return {
    exec: (sql, params, method) => serial(() => runOne({ sql, params, method })),
    batch: (queries) =>
      serial(async () => {
        await connection.beginTransaction();
        try {
          const results: { rows: unknown[] }[] = [];
          for (const query of queries) results.push(await runOne(query));
          await connection.commitTransaction();
          return results;
        } catch (error) {
          // The plugin may already have rolled back. A failed rollback must not hide the original error.
          try {
            if ((await connection.isTransactionActive()).result === true) {
              await connection.rollbackTransaction();
            }
          } catch (rollbackError) {
            console.error('The failed batch could not be rolled back', rollbackError);
          }
          throw error;
        }
      }),
  };
}

/**
 * Turns on SQLite's secure delete for the plugin's connection, so deleted rows are overwritten and
 * data wiped on logout or revocation doesn't linger in the file's free pages. It goes through
 * `query` (a cursor): on Android, `execute` uses `execSQL` and `run` a compiled update statement,
 * and both refuse a statement that returns a row, as this PRAGMA does. The plugin doesn't turn on
 * WAL, so there's one connection, and the setting lasts as long as it does: call this after each open.
 */
export async function secureDelete(connection: Pick<SqliteConnectionLike, 'query'>): Promise<void> {
  await connection.query('PRAGMA secure_delete = ON');
}
