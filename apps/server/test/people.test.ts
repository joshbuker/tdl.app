import { newId, type Id } from '@tdl/domain';
import { createClock, type Operation } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { auth, signUp } from './auth-helpers.ts';
import { testApp } from './db.ts';

const clock = createClock('device', () => Date.now());
const op = (record: Operation['record'], meta: Operation['meta']): Operation => ({ id: newId(), action: newId(), hlc: clock.tick(), record, meta, content: null });

type Target = { kind: 'list' | 'task'; id: Id };
interface PersonView {
  id: Id;
  username: string;
  givenName: string;
  familyName: string;
}

describe('POST /api/people', () => {
  let server: Awaited<ReturnType<typeof testApp>>;
  let alice: string;
  let bob: string;
  let carol: string;
  let dave: string;
  let ids: Record<'alice' | 'bob' | 'carol' | 'dave', Id>;
  const home = newId();
  const chores = newId();
  const dishes = newId();

  const me = async (token: string) => (await server.app.inject({ url: '/api/me', headers: auth(token) })).json<{ userId: Id }>().userId;
  const push = async (token: string, ops: Operation[]) => {
    const response = await server.app.inject({ method: 'POST', url: '/api/sync/push', headers: auth(token), payload: { ops } });
    expect(response.statusCode).toBe(200);
  };
  const share = async (target: Target, username: string, token = alice) => {
    const invited = await server.app.inject({ method: 'POST', url: '/api/invitations', headers: auth(token), payload: { target, username, role: 'editor' } });
    expect(invited.statusCode).toBe(201);
    const { id } = invited.json<{ id: Id }>();
    const grantee = { bob, carol, dave }[username as 'bob' | 'carol' | 'dave'];
    const accepted = await server.app.inject({ method: 'POST', url: `/api/invitations/${id}/accept`, headers: auth(grantee) });
    expect(accepted.statusCode).toBe(204);
  };
  const ask = (token: string, asked: Id[]) => server.app.inject({ method: 'POST', url: '/api/people', headers: auth(token), payload: { ids: asked } });
  const answer = async (token: string, asked: Id[]) => {
    const response = await ask(token, asked);
    expect(response.statusCode).toBe(200);
    return response.json<{ people: PersonView[] }>().people;
  };
  // Alice signed up as "Alice": the username is returned as typed, not lowercased.
  const person = (name: 'alice' | 'bob' | 'carol' | 'dave'): PersonView => {
    const typed = name === 'alice' ? 'Alice' : name;
    return { id: ids[name], username: typed, givenName: typed, familyName: 'Example' };
  };

  beforeAll(async () => {
    server = await testApp();
    alice = await signUp(server.app, 'Alice');
    bob = await signUp(server.app, 'bob');
    carol = await signUp(server.app, 'carol');
    dave = await signUp(server.app, 'dave');
    ids = { alice: await me(alice), bob: await me(bob), carol: await me(carol), dave: await me(dave) };
    await push(alice, [
      op({ type: 'list', id: home }, { kind: 'createList' }),
      op({ type: 'list', id: chores }, { kind: 'createList' }),
      op({ type: 'task', id: dishes }, { kind: 'createTask', listId: chores }),
    ]);
  });
  afterAll(async () => {
    await server.close();
  });

  test('before any sharing, you are answered only for yourself', async () => {
    expect(await answer(carol, [ids.alice])).toEqual([]);
    expect(await answer(alice, [ids.bob])).toEqual([]);
    expect(await answer(carol, [ids.carol])).toEqual([person('carol')]);
  });

  test('a list owner and its editor can ask for each other, and the username is the one they typed', async () => {
    await share({ kind: 'list', id: home }, 'bob');
    expect(await answer(bob, [ids.alice])).toEqual([person('alice')]);
    expect(await answer(alice, [ids.bob])).toEqual([person('bob')]);
  });

  test('unrelated people, unknown IDs and nobody-in-particular are left out the same way', async () => {
    expect(await answer(carol, [ids.alice])).toEqual([]);
    expect(await answer(bob, [ids.dave, newId()])).toEqual([]);
    expect(await answer(bob, [ids.bob, ids.dave, newId(), ids.alice]).then((p) => p.map((x) => x.id).sort())).toEqual([ids.alice, ids.bob].sort());
  });

  test('an editor cannot see the other editors, but the owner can', async () => {
    await share({ kind: 'list', id: home }, 'carol');
    expect(await answer(bob, [ids.carol])).toEqual([]);
    expect(await answer(carol, [ids.bob])).toEqual([]);
    expect(await answer(alice, [ids.bob, ids.carol])).toHaveLength(2);
    expect(await answer(carol, [ids.alice])).toHaveLength(1);
  });

  test('a task grant makes the list owner and the grantee known to each other', async () => {
    await share({ kind: 'task', id: dishes }, 'dave');
    expect(await answer(dave, [ids.alice])).toEqual([person('alice')]);
    expect(await answer(alice, [ids.dave])).toEqual([person('dave')]);
    expect(await answer(dave, [ids.bob, ids.carol])).toEqual([]);
  });

  test('201 IDs is invalid, and so are none', async () => {
    const tooMany = await ask(alice, Array.from({ length: 201 }, () => newId()));
    expect(tooMany.statusCode).toBe(422);
    expect(tooMany.json()).toMatchObject({ code: 'invalid' });
    expect((await ask(alice, [])).statusCode).toBe(422);
    expect((await ask(alice, [newId()])).statusCode).toBe(200);
  });

  test('without a session it is 401', async () => {
    const response = await server.app.inject({ method: 'POST', url: '/api/people', payload: { ids: [ids.alice] } });
    expect(response.statusCode).toBe(401);
  });
});
