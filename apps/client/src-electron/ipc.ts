// The main process's side of `window.tdl`. No Electron import, so Vitest tests it with a fake
// ipcMain; electron-main.ts passes the real one.
import type { SqlDriver } from '@tdl/device-store';
import { z } from 'zod';
import { IPC } from './ipc-channels.ts';
import { checkSql } from './sql-guard.ts';
import type { TokenStore } from './token-store.ts';
import type { IpcEventLike } from './trusted-sender.ts';

/** The part of Electron's `ipcMain` that `registerIpc` uses. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcEventLike, ...args: unknown[]) => unknown): void;
}

const method = z.enum(['run', 'all', 'values', 'get']);
const query = z.strictObject({ sql: z.string(), params: z.array(z.unknown()), method });
const execArgs = z.tuple([z.string(), z.array(z.unknown()), method]);
const batchArgs = z.tuple([z.array(query)]);
const noArgs = z.tuple([]);
const tokenSaveArgs = z.tuple([z.string().nullable()]);

function parse<T>(schema: z.ZodType<T>, args: unknown[]): T {
  const result = schema.safeParse(args);
  if (!result.success) throw new Error('invalid-arguments');
  return result.data;
}

/**
 * Handles the database and token channels. Each handler first checks the sender (else
 * `untrusted-sender`), then its arguments' shapes (else `invalid-arguments`), then runs `checkSql`
 * on every statement before the driver sees any of them (else `forbidden-sql`).
 */
export function registerIpc(
  ipcMain: IpcMainLike,
  handlers: {
    driver: SqlDriver;
    token: TokenStore;
    isTrustedSender: (event: IpcEventLike) => boolean;
  },
): void {
  const handle = (channel: string, listener: (args: unknown[]) => Promise<unknown>): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!handlers.isTrustedSender(event)) throw new Error('untrusted-sender');
      return await listener(args);
    });
  };

  handle(IPC.dbExec, async (args) => {
    const [sql, params, m] = parse(execArgs, args);
    checkSql(sql);
    return await handlers.driver.exec(sql, params, m);
  });
  handle(IPC.dbBatch, async (args) => {
    const [queries] = parse(batchArgs, args);
    for (const q of queries) checkSql(q.sql);
    return await handlers.driver.batch(queries);
  });
  handle(IPC.tokenLoad, async (args) => {
    parse(noArgs, args);
    return await handlers.token.load();
  });
  handle(IPC.tokenSave, async (args) => {
    const [token] = parse(tokenSaveArgs, args);
    await handlers.token.save(token);
  });
}
