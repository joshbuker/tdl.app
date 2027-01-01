import { DEFAULT_PRESET_VIEW, openPlace, treeRows, treeShape, treeTasks, type CreatedTask, type Id, type Link, type TreePlace } from '@tdl/domain';
import type { JsonValue } from '@tdl/sync';
import { describe, expect, test, vi } from 'vitest';
import { HINTS_KEY, OPEN_AFTER_KEY, OPEN_BEFORE_KEY, PageMemory, REVERSED_KEY } from '../src/page-memory.ts';
import { MemoryKeyValue } from '../src/platform.ts';

const NOTHING = { open: { after: [], before: [] }, reversed: false, dismissedHints: [] };

/** Every task these tests name is on the device. */
const KNOWN: ReadonlySet<Id> = new Set(['a', 'b', 'c']);

const loaded = async (keyValue = new MemoryKeyValue(), onError = vi.fn()) => {
  const memory = new PageMemory(onError);
  await memory.load(keyValue);
  return { memory, keyValue, onError };
};

const open =
  (...place: TreePlace) =>
  (places: readonly TreePlace[]) =>
    openPlace(places, place);

describe('PageMemory', () => {
  test('the keys', () => {
    expect([OPEN_AFTER_KEY, OPEN_BEFORE_KEY, REVERSED_KEY, HINTS_KEY]).toEqual(['tree.open.after', 'tree.open.before', 'tree.reversed', 'hints.dismissed']);
  });

  test('what is stored comes back after a restart, each direction on its own', async () => {
    const { memory, keyValue } = await loaded();
    expect(memory.view()).toEqual(NOTHING);
    await memory.changeOpenPlaces('after', open('a', 'b'), KNOWN);
    await memory.changeOpenPlaces('before', open('c'), KNOWN);
    await memory.setReversed(true);
    await memory.dismissHint('tree');

    const kept = { open: { after: [['a', 'b']], before: [['c']] }, reversed: true, dismissedHints: ['tree'] };
    expect(memory.view()).toEqual(kept);
    expect((await loaded(keyValue)).memory.view()).toEqual(kept);
  });

  test('a hint dismissed twice is kept once', async () => {
    const { memory } = await loaded();
    await memory.dismissHint('tree');
    await memory.dismissHint('tree');
    expect(memory.view().dismissedHints).toEqual(['tree']);
  });

  test.each<[string, JsonValue]>([
    ['a string', 'tree'],
    ['a list of numbers', [1, 2]],
  ])('%s in storage reads as nothing remembered', async (_, stored) => {
    const keyValue = new MemoryKeyValue();
    for (const key of [OPEN_AFTER_KEY, OPEN_BEFORE_KEY, REVERSED_KEY, HINTS_KEY]) await keyValue.set(key, stored);
    expect((await loaded(keyValue)).memory.view()).toEqual(NOTHING);
  });

  test('600 stored places read as the first 500', async () => {
    const keyValue = new MemoryKeyValue();
    await keyValue.set(
      OPEN_AFTER_KEY,
      Array.from({ length: 600 }, (_, i) => [`t${String(i)}`]),
    );
    const { after } = (await loaded(keyValue)).memory.view().open;
    expect(after).toHaveLength(500);
    expect([after[0], after[499]]).toEqual([['t0'], ['t499']]);
  });

  test('a change keeps at most 500 places, and drops the part down to a task no longer on the device', async () => {
    const { memory, keyValue } = await loaded();
    const known = new Set(Array.from({ length: 600 }, (_, i) => `t${String(i)}`));
    await memory.changeOpenPlaces('after', () => [['t0', 'gone', 't1'], ['gone'], ...[...known].map((id) => [id])], known);
    const { after } = memory.view().open;
    expect(after).toHaveLength(500);
    expect(after.slice(0, 2)).toEqual([['t1'], ['t0']]);
    expect(await keyValue.get(OPEN_AFTER_KEY)).toEqual(after);
  });

  test('a change shows before it is stored, and two in one turn both count', async () => {
    const { memory, keyValue } = await loaded();
    const first = memory.changeOpenPlaces('after', open('a'), KNOWN);
    const second = memory.changeOpenPlaces('after', open('b'), KNOWN);
    expect(memory.view().open.after).toEqual([['b'], ['a']]);
    expect(await keyValue.get(OPEN_AFTER_KEY)).toBeNull();
    await Promise.all([first, second]);
    expect(await keyValue.get(OPEN_AFTER_KEY)).toEqual([['b'], ['a']]);
  });

  test('a write that storage is slow to finish does not replace a newer one', async () => {
    const { memory, keyValue } = await loaded();
    const store = keyValue.set.bind(keyValue);
    let finish = (): void => undefined;
    const slow = new Promise<void>((resolve) => (finish = resolve));
    vi.spyOn(keyValue, 'set').mockImplementationOnce(async (key, value) => {
      await slow;
      await store(key, value);
    });
    const first = memory.changeOpenPlaces('after', open('a'), KNOWN);
    const second = memory.changeOpenPlaces('after', open('b'), KNOWN);
    // Time for the second to be stored, if it didn't wait for the first.
    await new Promise((resolve) => setTimeout(resolve));
    finish();
    await Promise.all([first, second]);
    expect(await keyValue.get(OPEN_AFTER_KEY)).toEqual([['b'], ['a']]);
  });

  test('a failed write is reported, what is shown stays, and the next one is stored', async () => {
    const { memory, keyValue, onError } = await loaded();
    const failure = new Error('full');
    vi.spyOn(keyValue, 'set').mockRejectedValueOnce(failure);
    await memory.setReversed(true);
    expect(onError).toHaveBeenCalledExactlyOnceWith(failure);
    expect(memory.view().reversed).toBe(true);
    await memory.dismissHint('tree');
    expect(await keyValue.get(HINTS_KEY)).toEqual(['tree']);
  });

  test('reset forgets all of it, and changes do nothing until loaded again', async () => {
    const { memory, keyValue } = await loaded();
    await memory.changeOpenPlaces('after', open('a'), KNOWN);
    await memory.changeOpenPlaces('before', open('b'), KNOWN);
    await memory.setReversed(true);
    await memory.dismissHint('tree');
    memory.reset();
    expect(memory.view()).toEqual(NOTHING);
    await memory.setReversed(false);
    await memory.changeOpenPlaces('after', open('c'), KNOWN);
    expect(memory.view()).toEqual(NOTHING);
    expect(await keyValue.get(REVERSED_KEY)).toBe(true);
    expect(await keyValue.get(OPEN_AFTER_KEY)).toEqual([['a']]);
  });

  test('a load that storage finishes after a reset leaves nothing remembered', async () => {
    const keyValue = new MemoryKeyValue();
    await keyValue.set(OPEN_AFTER_KEY, [['a']]);
    await keyValue.set(REVERSED_KEY, true);
    const read = keyValue.get.bind(keyValue);
    let finish = (): void => undefined;
    const slow = new Promise<void>((resolve) => (finish = resolve));
    vi.spyOn(keyValue, 'get').mockImplementation(async (key) => {
      await slow;
      return read(key);
    });
    const memory = new PageMemory(vi.fn());
    const loading = memory.load(keyValue);
    memory.reset();
    finish();
    await loading;
    expect(memory.view()).toEqual(NOTHING);
  });

  test('a write from an earlier session does not land in the next', async () => {
    const { memory, keyValue } = await loaded();
    const first = memory.changeOpenPlaces('after', open('a'), KNOWN);
    const waiting = memory.setReversed(true);
    memory.reset();
    const next = new MemoryKeyValue();
    await memory.load(next);
    await Promise.all([first, waiting]);
    expect(memory.view()).toEqual(NOTHING);
    expect(await keyValue.get(REVERSED_KEY)).toBeNull();
    expect(await next.get(OPEN_AFTER_KEY)).toBeNull();
    expect(await next.get(REVERSED_KEY)).toBeNull();
  });
});

describe('open branches when a task above them leaves the tree', () => {
  const task = (id: Id, listId: Id = 'Home'): CreatedTask => ({
    id,
    listId,
    title: id,
    notes: '',
    completedAt: null,
    schedule: null,
    duration: null,
    deadline: null,
    prioritizeDate: null,
    recurrence: null,
    occurrence: null,
    outcome: null,
    createdAt: '2026-01-01T00:00:00Z',
  });
  const link = (pre: Id, post: Id): Link => ({ id: `${pre}->${post}`, prerequisiteId: pre, postrequisiteId: post, kind: 'hard', reason: '' });

  const A = task('a', 'Shared');
  const TASKS = [A, task('b'), task('c'), task('d'), task('e')];
  const LINKS = [link('a', 'b'), link('b', 'c'), link('d', 'e')];

  /** The rows with these tasks visible, each as its place and whether it is open. */
  const rows = (tasks: CreatedTask[], places: readonly TreePlace[]): string[] => {
    const lists = new Map(['Home', 'Shared'].map((id) => [id, { id, ownerId: 'alice', title: id, color: '', icon: '', editorsCanShare: false }]));
    const held = treeTasks(
      {
        access: { lists, tasks: new Map(tasks.map((t) => [t.id, t])), grants: [] },
        lists,
        tasks,
        links: LINKS,
        userId: 'alice',
        defaultListId: 'Home',
        timeZone: 'Europe/London',
        now: Temporal.Instant.from('2026-11-18T12:00:00Z'),
      },
      'all',
      DEFAULT_PRESET_VIEW,
    );
    return treeRows(held, treeShape(held, 'after'), { places, everywhere: false }).rows.map((row) => `${row.place.join('/')} ${row.state}`);
  };

  /** 'a' and 'b' opened, and 'd'. */
  const opened = async () => {
    const { memory } = await loaded();
    const known = new Set(TASKS.map((t) => t.id));
    for (const place of [['a'], ['a', 'b'], ['d']]) await memory.changeOpenPlaces('after', open(...place), known);
    return { memory, known };
  };

  const foldD = (places: readonly TreePlace[]) => places.filter((place) => place[0] !== 'd');

  test('a branch under a trashed task is still open after another is folded and the task restored', async () => {
    const { memory, known } = await opened();
    // Trashed tasks are still on the device, so the controller counts them as known.
    await memory.changeOpenPlaces('after', foldD, known);
    expect(rows(TASKS, memory.view().open.after)).toEqual(['a open', 'a/b open', 'a/b/c leaf', 'd folded']);
  });

  test('one under a task whose list was unshared stays open as a root', async () => {
    const { memory, known } = await opened();
    known.delete('a');
    await memory.changeOpenPlaces('after', foldD, known);
    expect(
      rows(
        TASKS.filter((t) => t !== A),
        memory.view().open.after,
      ),
    ).toEqual(['b open', 'b/c leaf', 'd folded']);
  });
});
