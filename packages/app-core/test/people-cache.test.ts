import { newId, type Id, type Person } from '@tdl/domain';
import { NetworkError, type DeviceState } from '@tdl/sync';
import { describe, expect, test, vi } from 'vitest';
import { PeopleCache } from '../src/people-cache.ts';
import { MemoryKeyValue } from '../src/platform.ts';

const person = (name: string): Person => ({ id: newId(), username: name, givenName: name, familyName: 'Example' });

const stateWith = (userIds: Id[], ownerIds: Id[] = []): DeviceState =>
  ({
    lists: new Map(ownerIds.map((ownerId) => [newId(), { ownerId }])),
    grants: new Map(userIds.map((userId) => [newId(), { userId }])),
    tasks: new Map(),
    links: new Map(),
    settings: new Map(),
    trash: { lists: new Map(), tasks: new Map(), links: new Map(), subtasks: new Map(), listMarks: new Map() },
  }) as unknown as DeviceState;

async function setup(ask: (ids: Id[]) => Promise<Person[]>) {
  const keyValue = new MemoryKeyValue();
  const changed = vi.fn();
  const onError = vi.fn();
  const cache = new PeopleCache({ ask, canAsk: () => true, changed, onError });
  await cache.load(keyValue);
  return { cache, keyValue, changed, onError };
}

describe('PeopleCache', () => {
  test('a grant in the state triggers one request, then the person is known and nothing is asked again', async () => {
    const bob = person('bob');
    const ask = vi.fn((ids: Id[]) => Promise.resolve(ids.includes(bob.id) ? [bob] : []));
    const { cache, changed, keyValue } = await setup(ask);

    cache.observe(stateWith([bob.id]));
    await vi.waitFor(() => {
      expect(cache.get(bob.id)).toEqual(bob);
    });
    cache.observe(stateWith([bob.id]));

    expect(ask).toHaveBeenCalledExactlyOnceWith([bob.id]);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(await keyValue.get('people')).toEqual({ [bob.id]: bob });
  });

  test('list owners are asked for too, and ids that come in meanwhile go in the next request', async () => {
    const [bob, carol] = [person('bob'), person('carol')];
    let release: (people: Person[]) => void = () => undefined;
    const ask = vi
      .fn<(ids: Id[]) => Promise<Person[]>>()
      .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
      .mockImplementation((ids) => Promise.resolve([carol].filter((p) => ids.includes(p.id))));
    const { cache } = await setup(ask);

    cache.observe(stateWith([], [bob.id]));
    cache.request([carol.id]);
    await Promise.resolve();
    expect(ask).toHaveBeenCalledTimes(1);
    release([bob]);

    await vi.waitFor(() => {
      expect(cache.get(carol.id)).toEqual(carol);
    });
    expect(ask.mock.calls).toEqual([[[bob.id]], [[carol.id]]]);
    expect(cache.get(bob.id)).toEqual(bob);
  });

  test('owners of trashed lists and whoever trashed an item are asked for too', async () => {
    const [bob, carol, dave] = [person('bob'), person('carol'), person('dave')];
    const ask = vi.fn((ids: Id[]) => Promise.resolve([bob, carol, dave].filter((p) => ids.includes(p.id))));
    const { cache } = await setup(ask);
    const state = stateWith([]);
    state.trash.lists.set('house', { ownerId: bob.id, trashed: { at: '', by: carol.id } } as never);
    state.trash.tasks.set('fence', { trashed: { at: '', by: dave.id } } as never);
    state.trash.tasks.set('roof', { trashed: null } as never);

    cache.observe(state);

    await vi.waitFor(() => {
      expect(cache.get(dave.id)).toEqual(dave);
    });
    expect(ask).toHaveBeenCalledExactlyOnceWith([bob.id, carol.id, dave.id]);
  });

  test("whoever trashed a list known only by its mark is asked for (a task granted on its own)", async () => {
    const erin = person('erin');
    const ask = vi.fn((ids: Id[]) => Promise.resolve([erin].filter((p) => ids.includes(p.id))));
    const { cache } = await setup(ask);
    const state = stateWith([]);
    state.trash.listMarks.set('house', { at: '', by: erin.id });

    cache.observe(state);

    await vi.waitFor(() => {
      expect(cache.get(erin.id)).toEqual(erin);
    });
    expect(ask).toHaveBeenCalledExactlyOnceWith([erin.id]);
  });

  test('ids the server leaves out are not asked again', async () => {
    const stranger = newId();
    const ask = vi.fn(() => Promise.resolve([]));
    const { cache, changed } = await setup(ask);

    cache.request([stranger]);
    await vi.waitFor(() => {
      expect(changed).toHaveBeenCalled();
    });
    cache.request([stranger]);
    cache.observe(stateWith([stranger]));

    expect(ask).toHaveBeenCalledTimes(1);
    expect(cache.get(stranger)).toBeNull();
  });

  test('a failed request is retried only on the next call, and no error escapes', async () => {
    const bob = person('bob');
    const ask = vi.fn<(ids: Id[]) => Promise<Person[]>>().mockRejectedValueOnce(new NetworkError()).mockResolvedValue([bob]);
    const { cache, changed, onError } = await setup(ask);

    cache.observe(stateWith([bob.id]));
    await vi.waitFor(() => {
      expect(ask).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(cache.get(bob.id)).toBeNull();
    expect(changed).not.toHaveBeenCalled();

    cache.observe(stateWith([bob.id]));
    await vi.waitFor(() => {
      expect(cache.get(bob.id)).toEqual(bob);
    });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  test('a synchronous throw from ask is a failed request, and the next call asks again', async () => {
    const bob = person('bob');
    const ask = vi
      .fn<(ids: Id[]) => Promise<Person[]>>()
      .mockImplementationOnce(() => {
        throw new TypeError('sync boom');
      })
      .mockResolvedValue([bob]);
    const { cache, onError } = await setup(ask);

    cache.request([bob.id]);
    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(1);
    });
    cache.request([bob.id]);
    await vi.waitFor(() => {
      expect(cache.get(bob.id)).toEqual(bob);
    });
  });

  test('an unexpected failure goes to onError', async () => {
    const boom = new Error('boom');
    const { cache, onError } = await setup(() => Promise.reject(boom));
    cache.request([newId()]);
    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledWith(boom);
    });
  });

  test('people load from the key-value store, and reset forgets them and drops a request in flight', async () => {
    const [bob, carol] = [person('bob'), person('carol')];
    const keyValue = new MemoryKeyValue();
    await keyValue.set('people', { [bob.id]: { ...bob } });
    let release: (people: Person[]) => void = () => undefined;
    const ask = vi.fn(() => new Promise<Person[]>((resolve) => (release = resolve)));
    const cache = new PeopleCache({ ask, canAsk: () => true, changed: vi.fn(), onError: vi.fn() });
    await cache.load(keyValue);
    expect(cache.get(bob.id)).toEqual(bob);

    cache.request([carol.id]);
    cache.reset();
    release([carol]);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(cache.get(bob.id)).toBeNull();
    expect(cache.get(carol.id)).toBeNull();
  });

  test('nothing is asked while canAsk is false', async () => {
    const ask = vi.fn(() => Promise.resolve([]));
    const cache = new PeopleCache({ ask, canAsk: () => false, changed: vi.fn(), onError: vi.fn() });
    await cache.load(new MemoryKeyValue());
    cache.request([newId()]);
    expect(ask).not.toHaveBeenCalled();
  });
});
