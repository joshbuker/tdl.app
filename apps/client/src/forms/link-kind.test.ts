import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { newId, type Id } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, type Transport } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { setLinkKind } from './link-kind.ts';

const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};
const neverExpire: Timers = { set: () => 0, clear: () => undefined };
const done = { ok: true, value: undefined };

/** "Buy paint" before "Paint fence", with a hard link. */
async function setUp() {
  const store = new MemoryStore();
  const replica = await Replica.open({
    store,
    transport: offline,
    userId: newId(),
    deviceId: 'phone',
  });
  const list = await replica.createList('House');
  if (!list.ok) throw new Error('no list');
  const make = async (title: string): Promise<Id> => {
    const created = await replica.createTask(list.value, title);
    if (!created.ok) throw new Error('no task');
    return created.value;
  };
  const linked = await replica.addLink(await make('Buy paint'), await make('Paint fence'));
  if (!linked.ok) throw new Error('no link');
  const undo = new UndoController({
    replica,
    server: () => new ServerApi({ baseUrl: 'http://localhost', token: 'tok' }),
    keyValue: new MemoryKeyValue(),
    durationMs: () => 4500,
    onError: (error) => {
      throw error;
    },
    timers: neverExpire,
  });
  const kind = () => replica.state().links.get(linked.id)?.kind;
  return { store, replica, undo, link: linked.id, kind };
}

describe('setLinkKind', () => {
  test('called twice before the first is stored, it is one action, which one Undo reverts', async () => {
    const { replica, undo, link, kind } = await setUp();

    const both = [
      setLinkKind(undo, replica, link, 'soft'),
      setLinkKind(undo, replica, link, 'soft'),
    ];

    expect(await Promise.all(both)).toEqual([done, done]);
    expect(kind()).toBe('soft');
    await undo.undo();
    expect(kind()).toBe('hard');
  });

  test('a link that already has the kind is left alone, with no notice', async () => {
    const { replica, undo, link } = await setUp();
    expect(await setLinkKind(undo, replica, link, 'hard')).toEqual(done);
    expect(undo.held()).toBeNull();
  });

  test('after a change that failed, trying again works', async () => {
    const { store, replica, undo, link, kind } = await setUp();
    const putHeld = store.putHeld.bind(store);
    store.putHeld = () => Promise.reject(new Error('disk-full'));
    await expect(setLinkKind(undo, replica, link, 'soft')).rejects.toThrow('disk-full');
    store.putHeld = putHeld;
    await setLinkKind(undo, replica, link, 'soft');
    expect(kind()).toBe('soft');
  });
});
