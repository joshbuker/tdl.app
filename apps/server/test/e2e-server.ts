// The server for the web app's Playwright tests, exported as `@tdl/server/testing`.
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { eq, inArray } from 'drizzle-orm';
import { buildApp } from '../src/app.ts';
import { createDb, runMigrations, type Db } from '../src/db/client.ts';
import { lists, operations, session, tasks, user } from '../src/db/schema.ts';
import { lockFeedWrites } from '../src/sync/apply.ts';
import { insertFeed } from '../src/sync/visibility.ts';
import { testConfig } from './test-config.ts';

export { createDb, type Db };

export interface E2eServer {
  /** Where the server listens, e.g. http://127.0.0.1:41234. Also its configured origin. */
  url: string;
  /** The database, for test processes that open their own connection (see `createDb`). */
  databaseUrl: string;
  db: Db;
  close(): Promise<void>;
}

/** A free TCP port on 127.0.0.1. The server's origin must be known before it listens. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done, fail) => {
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', done);
  });
  const address = probe.address();
  await new Promise<void>((done) => {
    probe.close(() => {
      done();
    });
  });
  if (address === null || typeof address === 'string') throw new Error('no-port');
  return address.port;
}

/**
 * A Postgres 18 container, migrated, and the server serving the built web app from `webRoot`,
 * listening on 127.0.0.1 on `port`, or on a free port without one (a native build has its server's
 * address built in, so its tests need a fixed one).
 */
export async function startE2eServer(options: { webRoot: string; port?: number }): Promise<E2eServer> {
  // `fsync=off`: commits don't wait for the disk, as for the server's tests (global-setup.ts).
  const container = await new PostgreSqlContainer('postgres:18')
    .withCommand(['postgres', '-c', 'fsync=off'])
    .start();
  const databaseUrl = container.getConnectionUri();
  const handle = createDb(databaseUrl);
  try {
    await runMigrations(handle.db);
    const port = options.port ?? (await freePort());
    const url = `http://127.0.0.1:${String(port)}`;
    const config = { ...testConfig(databaseUrl), port, origin: url, webRoot: resolve(options.webRoot) };
    // The 30-day purge job is off: nothing in an e2e run is 30 days old.
    const app = await buildApp(config, { db: handle.db, purgeIntervalMs: null });
    await app.listen({ host: '127.0.0.1', port });
    return {
      url,
      databaseUrl,
      db: handle.db,
      close: async () => {
        await app.close();
        await handle.close();
        await container.stop();
      },
    };
  } catch (error) {
    await handle.close();
    await container.stop();
    throw error;
  }
}

/** Moves the expiry of every session of `username` into the past, as if they had lapsed. */
export async function expireSessions(db: Db, username: string): Promise<void> {
  const users = db.select({ id: user.id }).from(user).where(eq(user.username, username));
  await db
    .update(session)
    .set({ expiresAt: new Date(Date.now() - 60_000) })
    .where(inArray(session.userId, users));
}

/** The content changes the server holds for one record, in the order it received them. */
export async function contentChangesOf(db: Db, recordId: string): Promise<unknown[]> {
  const rows = await db
    .select({ content: operations.content })
    .from(operations)
    .where(eq(operations.recordId, recordId))
    .orderBy(operations.seq);
  return rows.map((row) => row.content).filter((content) => content !== null);
}

/** Whether the server holds the task or list as trashed (in the Trash, not yet permanently deleted). */
export async function trashedOn(db: Db, type: 'task' | 'list', id: string): Promise<boolean> {
  const table = type === 'task' ? tasks : lists;
  const [found] = await db.select({ trashedAt: table.trashedAt }).from(table).where(eq(table.id, id));
  return found?.trashedAt != null;
}

/** Whether the server still holds the task or list at all: false once it is permanently deleted. */
export async function existsOn(db: Db, type: 'task' | 'list', id: string): Promise<boolean> {
  const table = type === 'task' ? tasks : lists;
  const [found] = await db.select({ id: table.id }).from(table).where(eq(table.id, id));
  return found !== undefined;
}

/** The ID of the user named `username`. */
export async function userIdOf(db: Db, username: string): Promise<string> {
  const [found] = await db.select({ id: user.id }).from(user).where(eq(user.username, username));
  if (found === undefined) throw new Error(`no user ${username}`);
  return found.id;
}

/**
 * Stores a settings operation for `userId` and its feed row without validating it, as another
 * device with newer data would have made it (the server refuses such a value on push, e.g. a time
 * zone it doesn't know). Its HLC is ahead of the app's own operations.
 */
export async function insertSettingOp(db: Db, userId: string, field: string, value: unknown): Promise<void> {
  await db.transaction(async (tx) => {
    await lockFeedWrites(tx);
    const hlc = `${String(Date.now() + 60_000).padStart(15, '0')}:000000:e2e-device`;
    const [stored] = await tx
      .insert(operations)
      .values({ id: crypto.randomUUID(), action: crypto.randomUUID(), hlc, recordType: 'settings', recordId: userId, meta: null, content: { field, value, replaces: null }, authorId: userId })
      .returning({ seq: operations.seq });
    if (stored === undefined) throw new Error('operation not stored');
    await insertFeed(tx, [{ userId, kind: 'op', opSeq: stored.seq, recordType: 'settings', recordId: userId }]);
  });
}
