import type { ZodTypeProvider } from '@fastify/type-provider-zod';
import { visibleRecords, type Id } from '@tdl/domain';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { grants, lists, tasks, user } from '../db/schema.ts';
import { sessionOf, type RequireSession } from '../session-guard.ts';
import { collect } from '../sync/access-loader.ts';
import type { Tx } from '../sync/apply.ts';

const MAX_IDS = 200;
const personSchema = z.object({ id: z.uuid(), username: z.string(), givenName: z.string(), familyName: z.string() });

export function registerPeopleRoutes(app: FastifyInstance, db: Db, requireSession: RequireSession): void {
  app.withTypeProvider<ZodTypeProvider>().post(
    '/people',
    {
      preHandler: requireSession,
      schema: { body: z.object({ ids: z.array(z.uuid()).min(1).max(MAX_IDS) }), response: { 200: z.object({ people: z.array(personSchema) }) } },
    },
    async (request) => {
      const { userId } = sessionOf(request);
      const known = await db.transaction((tx) => knownPeople(tx, userId));
      const asked = [...new Set(request.body.ids)].filter((id) => known.has(id));
      if (asked.length === 0) return { people: [] };
      const rows = await db
        .select({ id: user.id, username: user.username, displayUsername: user.displayUsername, givenName: user.givenName, familyName: user.familyName })
        .from(user)
        .where(inArray(user.id, asked));
      // `username` is stored lowercased; `displayUsername` is what the user typed (as `/me` returns it).
      return { people: rows.map((r) => ({ id: r.id, username: r.displayUsername ?? r.username ?? '', givenName: r.givenName, familyName: r.familyName })) };
    },
  );
}

/**
 * The people `userId` may learn the names of: themselves, the owner of every list they have a role
 * on (or whose task is granted to them), and the grantee of every grant they can see. A fixed
 * number of queries, whatever the account's size.
 */
async function knownPeople(db: Tx, userId: Id): Promise<Set<Id>> {
  const owned = await db.select({ id: lists.id }).from(lists).where(eq(lists.ownerId, userId));
  const mine = await db.select({ kind: grants.targetKind, id: grants.targetId }).from(grants).where(eq(grants.userId, userId));
  // Task grants on the user's own lists are visible to them, as are the grants on those tasks.
  const grantedInOwned = await db
    .select({ id: grants.targetId })
    .from(grants)
    .innerJoin(tasks, eq(tasks.id, grants.targetId))
    .innerJoin(lists, eq(lists.id, tasks.listId))
    .where(and(eq(grants.targetKind, 'task'), eq(lists.ownerId, userId)));

  const data = await collect(db, {
    listIds: [...owned.map((l) => l.id), ...mine.filter((g) => g.kind === 'list').map((g) => g.id)],
    taskIds: [...mine.filter((g) => g.kind === 'task').map((g) => g.id), ...grantedInOwned.map((t) => t.id)],
  });
  const visible = visibleRecords(data, [], userId);
  const listIds = new Set([...visible.lists, ...[...visible.tasks].flatMap((t) => data.tasks.get(t)?.listId ?? [])]);

  const known = new Set<Id>([userId]);
  for (const listId of listIds) {
    const list = data.lists.get(listId);
    if (list !== undefined) known.add(list.ownerId);
  }
  for (const grant of data.grants) {
    if (visible.grants.has(grant.id)) known.add(grant.userId);
  }
  return known;
}
