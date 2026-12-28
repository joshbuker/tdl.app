// What the server's feed says a user's state is, to compare devices with.
import type { Id, Tagging } from '@tdl/domain';
import { feedEntrySchema, forgetOps, materialize, pullPageSchema, type DeviceState, type FeedOp } from '@tdl/sync';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { feed, operations, taggings, tags, tasks } from '../../src/db/schema.ts';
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

/** The user's tags as the server has them, by ID: what a device's `tags` should say. */
export async function serverTags(server: TestServer, user: User): Promise<Map<Id, { ownerId: Id }>> {
  const rows = await server.db.select().from(tags).where(eq(tags.ownerId, user.userId));
  return new Map(rows.map(({ id, ownerId }) => [id, { ownerId }]));
}

/** The taggings of the user's tags on these tasks as the server has them, every one of a pair with several. */
export async function serverTaggings(server: TestServer, user: User, taskIds: Id[]): Promise<Map<Id, Tagging>> {
  const rows = await server.db
    .select({ id: taggings.id, taskId: taggings.taskId, tagId: taggings.tagId })
    .from(taggings)
    .innerJoin(tags, eq(tags.id, taggings.tagId))
    .where(and(eq(tags.ownerId, user.userId), inArray(taggings.taskId, taskIds)));
  return new Map(rows.map((tagging) => [tagging.id, tagging]));
}

/**
 * Feed entries of any kind about a tag or tagging that someone else made. There should never be
 * one, until tags are shared. The author comes from the operation that made the record, so entries
 * about a record whose operations were purged are missed: tags.test.ts covers those.
 */
export function othersTagsInFeeds(server: TestServer) {
  return server.db
    .select({ userId: feed.userId, kind: feed.kind, recordType: feed.recordType, recordId: feed.recordId })
    .from(feed)
    .innerJoin(operations, and(eq(operations.recordType, feed.recordType), eq(operations.recordId, feed.recordId)))
    .where(and(inArray(feed.recordType, ['tag', 'tagging']), sql`${operations.meta}->>'kind' in ('createTag', 'createTagging')`, ne(operations.authorId, feed.userId)));
}
