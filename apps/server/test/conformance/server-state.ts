// What the server's feed says a user's state is, to compare devices with.
import type { Id } from '@tdl/domain';
import { feedEntrySchema, forgetOps, materialize, pullPageSchema, type DeviceState, type FeedOp } from '@tdl/sync';
import { inArray } from 'drizzle-orm';
import { tasks } from '../../src/db/schema.ts';
import type { TestServer, User } from '../acceptance/harness.ts';

/** The state `materialize` gives over the user's whole feed, applying `forget`s as a Replica does. */
export async function serverState(server: TestServer, user: User): Promise<DeviceState> {
  let confirmed = new Map<Id, FeedOp>();
  let after = 0;
  for (;;) {
    const reply = await server.request('GET', `/api/sync/pull?after=${String(after)}&limit=1000`, { token: user.token });
    const page = pullPageSchema.parse(reply.body);
    for (const raw of page.entries) {
      const entry = feedEntrySchema.parse(raw);
      if (entry.kind === 'op') confirmed.set(entry.op.id, entry.op);
      else confirmed = new Map(forgetOps([...confirmed.values()], entry.record).map((op) => [op.id, op]));
    }
    if (!page.more) return materialize(confirmed.values());
    after = page.cursor;
  }
}

/** The list the server has each of these tasks in, which decides who may see it. */
export async function serverLists(server: TestServer, taskIds: Id[]): Promise<Map<Id, Id>> {
  const rows = await server.db.select({ id: tasks.id, listId: tasks.listId }).from(tasks).where(inArray(tasks.id, taskIds));
  return new Map(rows.map((task) => [task.id, task.listId]));
}
