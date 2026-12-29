import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { newId, type Id, type Recurrence, type Validated } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, tagIdsOf, type Transport } from '@tdl/sync';
import { describe, expect, test, vi } from 'vitest';
import { CreateEntry, createTask, linkTask, pickCreate } from './create-task.ts';
import { pickedDates } from './date-picker.ts';

type Created = { title: string; notes: string };

/** A create that records what it was asked for, finishing when `finish` is called. */
function controlled(): {
  calls: Created[];
  finish: (result?: Validated<unknown>) => void;
  create: (title: string, notes: string) => Promise<Validated<unknown>>;
} {
  const calls: Created[] = [];
  const waiting: ((result: Validated<unknown>) => void)[] = [];
  return {
    calls,
    finish: (result = { ok: true, value: undefined }) => waiting.shift()?.(result),
    create: (title, notes) => {
      calls.push({ title, notes });
      return new Promise((resolve) => waiting.push(resolve));
    },
  };
}

const ok = (): Promise<Validated<unknown>> => Promise.resolve({ ok: true, value: undefined });

describe('CreateEntry', () => {
  test('adds the title and notes, then clears them for the next task', async () => {
    const created: Created[] = [];
    const entry = new CreateEntry((title, notes) => {
      created.push({ title, notes });
      return ok();
    });
    entry.title = 'Buy milk';
    entry.notes = 'Semi-skimmed';

    expect(await entry.submit()).toBe('created');
    expect(created).toEqual([{ title: 'Buy milk', notes: 'Semi-skimmed' }]);
    expect(entry).toMatchObject({ title: '', notes: '', error: null });
  });

  test('a blank title adds nothing and says a title is required', async () => {
    const created: Created[] = [];
    const entry = new CreateEntry((title, notes) => {
      created.push({ title, notes });
      return ok();
    });
    entry.title = '   ';
    entry.notes = 'Something';

    expect(await entry.submit()).toBe('invalid');
    expect(created).toEqual([]);
    expect(entry).toMatchObject({ title: '   ', notes: 'Something', error: 'errors.required' });
  });

  test('a title over 500 characters adds nothing and says it is too long', async () => {
    const entry = new CreateEntry(ok);
    entry.title = 'a'.repeat(501);

    expect(await entry.submit()).toBe('invalid');
    expect(entry.error).toBe('errors.too-long');
  });

  test('a title is one line: line breaks typed or pasted become spaces', () => {
    const entry = new CreateEntry(ok);

    entry.type('Buy\nmilk\r\nand eggs');

    expect(entry.title).toBe('Buy milk and eggs');
  });

  test('what submit is given goes to create, as it was then', async () => {
    const lists: string[] = [];
    const entry = new CreateEntry<string>((_title, _notes, listId) => {
      lists.push(listId);
      return ok();
    });
    entry.title = 'Buy milk';

    await entry.submit('groceries');

    expect(lists).toEqual(['groceries']);
  });

  test('typing clears the error', async () => {
    const entry = new CreateEntry(ok);
    await entry.submit();
    expect(entry.error).toBe('errors.required');

    entry.type('B');

    expect(entry).toMatchObject({ title: 'B', error: null });
  });

  test('titles added quickly are created one after another, in order', async () => {
    const pending = controlled();
    const entry = new CreateEntry(pending.create);

    entry.title = 'Buy milk';
    const first = entry.submit();
    entry.title = 'Buy eggs';
    const second = entry.submit();
    // The box is ready for the next title at once.
    expect(entry.title).toBe('');
    await Promise.resolve();
    expect(pending.calls.map((call) => call.title)).toEqual(['Buy milk']);

    pending.finish();
    expect(await first).toBe('created');
    await Promise.resolve();
    expect(pending.calls.map((call) => call.title)).toEqual(['Buy milk', 'Buy eggs']);
    pending.finish();
    expect(await second).toBe('created');
  });

  test('a refused create puts the title back, unless something new was typed', async () => {
    const refused: Validated<unknown> = {
      ok: false,
      errors: [{ field: 'listId', code: 'forbidden' }],
    };
    const entry = new CreateEntry(() => Promise.resolve(refused));
    entry.title = 'Buy milk';
    entry.notes = 'Semi-skimmed';

    expect(await entry.submit()).toBe('failed');
    expect(entry).toMatchObject({
      title: 'Buy milk',
      notes: 'Semi-skimmed',
      error: 'errors.forbidden',
    });

    const pending = controlled();
    const typedOn = new CreateEntry(pending.create);
    typedOn.title = 'Buy milk';
    const result = typedOn.submit();
    typedOn.type('Buy eggs');
    await Promise.resolve();
    pending.finish(refused);

    expect(await result).toBe('failed');
    expect(typedOn).toMatchObject({ title: 'Buy eggs', error: 'errors.forbidden' });
  });

  test('a create that throws is reported like a refusal', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const entry = new CreateEntry(() => Promise.reject(new Error('disk full')));
    entry.title = 'Buy milk';

    expect(await entry.submit()).toBe('failed');
    expect(entry).toMatchObject({ title: 'Buy milk', error: 'errors.unknown' });
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  test('reset empties the box and its error', async () => {
    const entry = new CreateEntry(ok);
    await entry.submit();
    entry.title = 'Buy';
    entry.notes = 'x';

    entry.reset();

    expect(entry).toMatchObject({ title: '', notes: '', error: null });
  });
});

/** A device that never reaches the server: everything stays on it. */
const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};

/** Notices that never go by themselves, so a held action stays held. */
const neverExpire: Timers = { set: () => 0, clear: () => undefined };

/** A replica with "Paint fence" (and any other tasks named) in one list, and Undo over it. */
async function withFence(...others: string[]) {
  const store = new MemoryStore();
  const replica = await Replica.open({
    store,
    transport: offline,
    userId: newId(),
    deviceId: 'phone',
  });
  const list = await replica.createList('House');
  if (!list.ok) throw new Error('no list');
  const ids: Id[] = [];
  for (const title of ['Paint fence', ...others]) {
    const created = await replica.createTask(list.value, title);
    if (!created.ok) throw new Error('no task');
    ids.push(created.value);
  }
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
  return { store, replica, undo, listId: list.value, fence: ids[0] as Id, ids: ids.slice(1) };
}

const titled = (replica: Replica, title: string) =>
  [...replica.state().tasks.values()].filter((t) => t.title === title);
const linksOf = (replica: Replica) =>
  [...replica.state().links.values()].map((l) => [l.prerequisiteId, l.postrequisiteId]);
const kindsOf = (replica: Replica) => [...replica.state().links.values()].map((l) => l.kind);

describe('createTask', () => {
  test('without a link, creates the task alone, held with a notice naming it', async () => {
    const { replica, undo, listId } = await withFence();

    const result = await createTask(undo, replica, { listId, link: null }, 'Buy paint', '');

    expect(result.ok).toBe(true);
    expect(titled(replica, 'Buy paint')).toHaveLength(1);
    expect(undo.held()).toMatchObject({
      notice: { key: 'undo.taskCreated', params: { title: 'Buy paint' } },
    });
  });

  test('with dates, sets them in the same action, and one Undo reverts both', async () => {
    const { replica, undo, listId } = await withFence();

    const result = await createTask(
      undo,
      replica,
      { listId, link: null, dates: { deadline: '2026-11-20', duration: 'PT2H' } },
      'Buy paint',
      '',
    );

    expect(result.ok).toBe(true);
    expect(titled(replica, 'Buy paint')[0]).toMatchObject({
      deadline: '2026-11-20',
      duration: 'PT2H',
      schedule: null,
    });
    expect(undo.held()).toMatchObject({ kind: 'edit' });

    await undo.undo();

    expect(titled(replica, 'Buy paint')).toHaveLength(0);
  });

  test('with a repeat, creates the task then sets its repeat, as one held action', async () => {
    const { replica, undo, listId } = await withFence();
    // Thursday 24 December 2026, 12:00 in London.
    const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
    const everySaturday: Recurrence = {
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['sat'],
      anchor: '2026-12-26',
    };
    const setRecurrence = vi.spyOn(replica, 'setRecurrence');

    const result = await createTask(
      undo,
      replica,
      { listId, link: null, repeat: { rule: everySaturday, start: '2027-01-02', ctx } },
      'Do laundry',
      '',
    );

    expect(result.ok).toBe(true);
    const [laundry] = titled(replica, 'Do laundry');
    expect(laundry).toMatchObject({ recurrence: everySaturday, schedule: '2027-01-02' });
    const held = undo.held();
    expect(held).toMatchObject({ kind: 'edit', notice: { key: 'undo.taskCreated' } });
    // In the same action as the create.
    expect(setRecurrence).toHaveBeenCalledWith(laundry?.id, everySaturday, ctx, {
      action: held?.kind === 'edit' ? held.action : undefined,
      start: '2027-01-02',
    });

    await undo.undo();

    expect(titled(replica, 'Do laundry')).toHaveLength(0);
  });

  test('a date that is refused cancels the new task too', async () => {
    const { replica, undo, listId } = await withFence();

    const result = await createTask(
      undo,
      replica,
      { listId, link: null, dates: { deadline: 'next week' } },
      'Buy paint',
      '',
    );

    expect(result.ok).toBe(false);
    expect(titled(replica, 'Buy paint')).toHaveLength(0);
  });

  test('linked: creates the task and links it as one held action, and Undo removes both', async () => {
    const { replica, undo, listId, fence } = await withFence();
    const link = { taskId: fence, side: 'prerequisite' as const };
    const pendingBefore = replica.pending().length;

    const result = await createTask(undo, replica, { listId, link }, '  Buy paint ', 'Primer too');

    if (!result.ok) expect.fail('not created');
    expect(titled(replica, 'Buy paint')).toMatchObject([{ listId, notes: 'Primer too' }]);
    expect(linksOf(replica)).toEqual([[result.value, fence]]);
    expect(undo.held()).toMatchObject({
      notice: { key: 'undo.createdPrerequisite', params: { title: 'Buy paint' } },
    });

    await undo.undo();
    expect(titled(replica, 'Buy paint')).toEqual([]);
    expect(linksOf(replica)).toEqual([]);
    expect(replica.pending()).toHaveLength(pendingBefore);
  });

  test('linked as a postrequisite, the link goes from the task', async () => {
    const { replica, undo, listId, fence } = await withFence();

    const result = await createTask(
      undo,
      replica,
      { listId, link: { taskId: fence, side: 'postrequisite' } },
      'Clean brushes',
      '',
    );

    if (!result.ok) expect.fail('not created');
    expect(linksOf(replica)).toEqual([[fence, result.value]]);
    expect(undo.held()).toMatchObject({ notice: { key: 'undo.createdPostrequisite' } });
  });

  test('linked as soft, the kind is set in the same action, and Undo reverts it all', async () => {
    const { replica, undo, listId, fence } = await withFence();
    const link = { taskId: fence, side: 'prerequisite' as const };

    await createTask(undo, replica, { listId, link, linkKind: 'soft' }, 'Buy paint', '');

    expect(kindsOf(replica)).toEqual(['soft']);
    await undo.undo();
    expect(titled(replica, 'Buy paint')).toEqual([]);
    expect(linksOf(replica)).toEqual([]);
  });

  test('without a kind, the link is hard', async () => {
    const { replica, undo, listId, fence } = await withFence();

    await createTask(
      undo,
      replica,
      { listId, link: { taskId: fence, side: 'prerequisite' } },
      'Buy paint',
      '',
    );

    expect(kindsOf(replica)).toEqual(['hard']);
  });

  test('the task, its link and the kind are on their way to storage at once, for a page about to go', async () => {
    const { store, replica, undo, listId, fence } = await withFence();
    const written: unknown[] = [];
    const putHeld = store.putHeld.bind(store);
    store.putHeld = (action, ops) => {
      written.push(...ops.map((op) => op.meta?.kind ?? op.content?.field));
      return putHeld(action, ops);
    };

    const creating = createTask(
      undo,
      replica,
      { listId, link: { taskId: fence, side: 'prerequisite' }, linkKind: 'soft' },
      'Buy paint',
      '',
    );

    // Before anything is awaited.
    expect(written).toEqual(['createTask', 'title', 'createLink', 'kind']);
    expect((await creating).ok).toBe(true);
  });

  test('when device storage fails partway, no task is left, and trying again makes one', async () => {
    const { store, replica, undo, listId } = await withFence();
    const putHeld = store.putHeld.bind(store);
    let writes = 0;
    store.putHeld = (action, ops) => {
      writes += 1;
      // The second is the date.
      return writes === 2 ? Promise.reject(new Error('disk-full')) : putHeld(action, ops);
    };
    const add = () =>
      createTask(
        undo,
        replica,
        { listId, link: null, dates: { deadline: '2026-12-30' } },
        'Buy paint',
        '',
      );

    await expect(add()).rejects.toThrow('disk-full');
    expect(titled(replica, 'Buy paint')).toEqual([]);
    expect(undo.held()).toBeNull();

    expect((await add()).ok).toBe(true);
    expect(titled(replica, 'Buy paint').map((task) => task.deadline)).toEqual(['2026-12-30']);
  });

  test("a link that can't be made cancels the new task too", async () => {
    const { replica, undo, listId } = await withFence();

    const result = await createTask(
      undo,
      replica,
      { listId, link: { taskId: 'missing', side: 'prerequisite' } },
      'Buy paint',
      '',
    );

    expect(result).toEqual({ ok: false, errors: [{ field: 'link', code: 'forbidden' }] });
    expect(titled(replica, 'Buy paint')).toEqual([]);
    expect(undo.held()).toBeNull();
    expect(replica.heldAction()).toBeNull();
  });

  test('a link refused because a task repeats says so, and cancels the new task', async () => {
    const { replica, undo, listId, fence } = await withFence();
    const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
    const daily: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-24' };
    const repeating = await replica.setRecurrence(fence, daily, ctx);
    if (!repeating.ok) expect.fail('no repeat');

    const result = await createTask(
      undo,
      replica,
      { listId, link: { taskId: fence, side: 'prerequisite' } },
      'Buy paint',
      '',
    );

    expect(result).toEqual({ ok: false, errors: [{ field: 'link', code: 'recurring' }] });
    expect(titled(replica, 'Buy paint')).toEqual([]);
  });
});

describe('createTask, with a filter hiding the new task', () => {
  /** Creates "Buy paint" with a deadline, a tag and a link, on a page `hiddenHere` answers for. */
  async function create(hiddenHere: (id: Id) => boolean) {
    const setup = await withFence();
    const { undo, replica, listId, fence } = setup;
    const target = {
      listId,
      link: { taskId: fence, side: 'prerequisite' as const },
      dates: { deadline: '2026-11-20' },
      tags: { add: [], remove: [], create: ['garden'] },
    };
    const result = await createTask(undo, replica, target, 'Buy paint', '', hiddenHere);
    return { ...setup, result };
  }
  const added = { key: 'undo.createdPrerequisite', params: { title: 'Buy paint' } };

  test('the notice says so, asked once the dates, tags and link are set', async () => {
    const seen: unknown[] = [];
    const { undo, replica, listId, fence } = await withFence();
    const link = { taskId: fence, side: 'prerequisite' as const };
    const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
    const weekly: Recurrence = {
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['sat'],
      anchor: '2026-12-26',
    };
    const hiddenHere = (id: Id): boolean => {
      const task = replica.state().tasks.get(id);
      const { deadline, recurrence } = task ?? {};
      seen.push([
        deadline,
        recurrence,
        tagIdsOf(replica.state(), id).size,
        linksOf(replica).length,
      ]);
      return true;
    };
    const tags = { add: [], remove: [], create: ['garden'] };
    const dates = { deadline: '2026-11-20' };

    await createTask(undo, replica, { listId, link, dates, tags }, 'Buy paint', '', hiddenHere);
    expect(undo.held()).toMatchObject({ notice: { ...added, more: 'undo.hiddenByFilter' } });

    // A linked task can't repeat, so that's another.
    const repeat = { rule: weekly, start: '2026-12-26', ctx };
    await createTask(undo, replica, { listId, link: null, repeat }, 'Do laundry', '', hiddenHere);
    expect(seen).toEqual([
      ['2026-11-20', null, 1, 1],
      [null, weekly, 0, 1],
    ]);
  });

  test('the notice says nothing more when no filter hides it', async () => {
    const { undo, result } = await create(() => false);

    expect(result.ok).toBe(true);
    expect(undo.held()).toMatchObject({ kind: 'edit', notice: added });
    expect(undo.held()?.notice).not.toHaveProperty('more');
  });

  test('the task still counts as created when asking fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { undo, replica, result } = await create(() => {
      throw new Error('no such page');
    });

    expect(result.ok).toBe(true);
    expect(titled(replica, 'Buy paint')).toHaveLength(1);
    expect(undo.held()?.notice).toEqual(added);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  test("a task that isn't created isn't asked about", async () => {
    const { replica, undo } = await withFence();
    const hiddenHere = vi.fn(() => true);

    await createTask(undo, replica, { listId: 'missing', link: null }, 'Buy paint', '', hiddenHere);

    expect(hiddenHere).not.toHaveBeenCalled();
    expect(undo.held()).toBeNull();
  });
});

describe('createTask with tags', () => {
  const tagsOf = (replica: Replica, title: string): string[] =>
    [...tagIdsOf(replica.state(), titled(replica, title)[0]?.id ?? '')]
      .map((id) => replica.state().tags.get(id)?.title ?? '?')
      .sort();

  test('tags the task, with a new tag too, in one action that Undo reverts whole', async () => {
    const { replica, undo, listId } = await withFence();
    const errands = await replica.createTag({ title: 'Errands' });
    if (!errands.ok) expect.fail('no tag');

    const result = await createTask(
      undo,
      replica,
      { listId, link: null, tags: { add: [errands.value], remove: [], create: ['garden'] } },
      'Mow lawn',
      '',
    );

    expect(result.ok).toBe(true);
    expect(tagsOf(replica, 'Mow lawn')).toEqual(['Errands', 'garden']);
    expect(undo.held()).toMatchObject({ notice: { key: 'undo.taskCreated' } });

    await undo.undo();

    expect(titled(replica, 'Mow lawn')).toEqual([]);
    expect(replica.state().taggings.size).toBe(0);
    expect([...replica.state().tags.values()].map((tag) => tag.title)).toEqual(['Errands']);
  });

  test('two tasks added at once with the same new tag share it, and Undo takes back only the second task', async () => {
    const { replica, undo, listId } = await withFence();
    const target = { listId, link: null, tags: { add: [], remove: [], create: ['garden'] } };

    // The second before the first is stored.
    const results = await Promise.all([
      createTask(undo, replica, target, 'Mow lawn', ''),
      createTask(undo, replica, target, 'Trim hedge', ''),
    ]);

    expect(results.map((result) => result.ok)).toEqual([true, true]);
    expect(replica.state().tags.size).toBe(1);
    expect(tagsOf(replica, 'Mow lawn')).toEqual(['garden']);
    expect(tagsOf(replica, 'Trim hedge')).toEqual(['garden']);

    // Adding the second applied the first, so the tag the first made stays, on its own task.
    await undo.undo();

    expect(titled(replica, 'Trim hedge')).toEqual([]);
    expect(tagsOf(replica, 'Mow lawn')).toEqual(['garden']);
    expect(replica.state().tags.size).toBe(1);
    expect(replica.state().taggings.size).toBe(1);
  });

  test('a chosen tag that was deleted meanwhile is left out, and the task is still created', async () => {
    const { replica, undo, listId } = await withFence();
    const errands = await replica.createTag({ title: 'Errands' });
    const phone = await replica.createTag({ title: 'Phone' });
    if (!errands.ok || !phone.ok) expect.fail('no tag');
    await replica.deleteTag(phone.value);

    const result = await createTask(
      undo,
      replica,
      {
        listId,
        link: null,
        tags: { add: [phone.value, errands.value], remove: [], create: [] },
      },
      'Buy milk',
      '',
    );

    expect(result.ok).toBe(true);
    expect(tagsOf(replica, 'Buy milk')).toEqual(['Errands']);
  });

  test('the task and its tags are on their way to storage at once, for a page about to go', async () => {
    const { store, replica, undo, listId } = await withFence();
    const errands = await replica.createTag({ title: 'Errands' });
    if (!errands.ok) expect.fail('no tag');
    const writes: number[] = [];
    const putHeld = store.putHeld.bind(store);
    store.putHeld = (action, ops) => {
      writes.push(ops.length);
      return putHeld(action, ops);
    };

    const creating = createTask(
      undo,
      replica,
      { listId, link: null, tags: { add: [errands.value], remove: [], create: ['garden'] } },
      'Mow lawn',
      '',
    );

    // Before anything is awaited: the task, its tag, and the new tag with its place on the task.
    expect(writes).toHaveLength(4);
    await creating;
    expect(tagsOf(replica, 'Mow lawn')).toEqual(['Errands', 'garden']);
  });

  test("a task that can't be made makes no new tag", async () => {
    const { replica, undo } = await withFence();

    const result = await createTask(
      undo,
      replica,
      { listId: 'missing', link: null, tags: { add: [], remove: [], create: ['garden'] } },
      'Mow lawn',
      '',
    );

    expect(result).toEqual({ ok: false, errors: [{ field: 'listId', code: 'forbidden' }] });
    expect(replica.state().tags.size).toBe(0);
    expect(undo.held()).toBeNull();
  });

  test("a link that can't be made cancels the new tag too", async () => {
    const { replica, undo, listId } = await withFence();

    const result = await createTask(
      undo,
      replica,
      {
        listId,
        link: { taskId: 'missing', side: 'prerequisite' },
        tags: { add: [], remove: [], create: ['garden'] },
      },
      'Mow lawn',
      '',
    );

    expect(result.ok).toBe(false);
    expect(replica.state().tags.size).toBe(0);
  });
});

describe('createTask from a subtask', () => {
  test('creates the task, links it as a prerequisite and removes the subtask, as one Undo', async () => {
    const { replica, undo, listId, fence } = await withFence();
    const added = await replica.addSubtask(fence, 'Buy adapter');
    if (!added.ok) expect.fail('no subtask');
    const link = { taskId: fence, side: 'prerequisite' as const };

    const result = await createTask(
      undo,
      replica,
      { listId, link, fromSubtask: added.id },
      'Buy adapter',
      '',
    );

    if (!result.ok) expect.fail('not created');
    expect(linksOf(replica)).toEqual([[result.value, fence]]);
    expect(replica.state().subtasks.size).toBe(0);
    // The subtask's history says which task it became.
    expect(replica.history(fence).map((entry) => entry.change)).toContainEqual({
      field: 'convertedTo',
      value: result.value,
      replaces: null,
    });
    expect(undo.held()).toMatchObject({
      notice: { key: 'undo.subtaskConverted', params: { title: 'Buy adapter' } },
    });

    await undo.undo();
    expect(titled(replica, 'Buy adapter')).toEqual([]);
    expect(linksOf(replica)).toEqual([]);
    expect([...replica.state().subtasks.values()].map((s) => s.title)).toEqual(['Buy adapter']);
  });

  test('the link is always hard', async () => {
    const { replica, undo, listId, fence } = await withFence();
    const added = await replica.addSubtask(fence, 'Buy adapter');
    if (!added.ok) expect.fail('no subtask');

    await createTask(
      undo,
      replica,
      {
        listId,
        link: { taskId: fence, side: 'prerequisite' },
        linkKind: 'soft',
        fromSubtask: added.id,
      },
      'Buy adapter',
      '',
    );

    expect(kindsOf(replica)).toEqual(['hard']);
  });

  test('a subtask that cannot be removed cancels the task and its link too', async () => {
    const { replica, undo, listId, fence } = await withFence();

    const result = await createTask(
      undo,
      replica,
      { listId, link: { taskId: fence, side: 'prerequisite' }, fromSubtask: 'missing' },
      'Buy adapter',
      '',
    );

    expect(result.ok).toBe(false);
    expect(titled(replica, 'Buy adapter')).toEqual([]);
    expect(linksOf(replica)).toEqual([]);
    expect(undo.held()).toBeNull();
  });
});

describe('linkTask', () => {
  test('links an existing task on the chosen side, held with a notice', async () => {
    const { replica, undo, fence, ids } = await withFence('Buy paint');
    const [paint] = ids as [Id];

    const link = { taskId: fence, side: 'prerequisite' as const };
    const result = await linkTask(undo, replica, link, paint, 'hard');

    expect(result.ok).toBe(true);
    expect(linksOf(replica)).toEqual([[paint, fence]]);
    expect(kindsOf(replica)).toEqual(['hard']);
    expect(undo.held()).toMatchObject({ notice: { key: 'undo.linked' } });
  });

  test('links as soft in the same action, which one Undo reverts', async () => {
    const { replica, undo, fence, ids } = await withFence('Buy paint');
    const [paint] = ids as [Id];

    const link = { taskId: fence, side: 'prerequisite' as const };
    await linkTask(undo, replica, link, paint, 'soft');

    expect(kindsOf(replica)).toEqual(['soft']);
    await undo.undo();
    expect(linksOf(replica)).toEqual([]);
  });

  test('a refused link says why and holds nothing', async () => {
    const { replica, undo, fence } = await withFence();

    const link = { taskId: fence, side: 'postrequisite' as const };
    const result = await linkTask(undo, replica, link, fence, 'hard');

    expect(result).toEqual({ ok: false, rejection: { code: 'self' } });
    expect(undo.held()).toBeNull();
  });
});

describe('pickCreate', () => {
  // Thursday 24 December 2026, 12:00 in London.
  const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
  const everySaturday: Recurrence = {
    kind: 'fixed',
    unit: 'week',
    every: 1,
    weekdays: ['sat'],
    anchor: '2026-12-26',
  };
  const none = { date: null, time: null, duration: null };
  const day = (text: string) => ({ ...none, date: Temporal.PlainDate.from(text) });
  const empty = { values: { schedule: none, deadline: none, prioritize: none }, repeat: null };
  /** After typing "every saturday": the repeat, and the date chip on its first occurrence. */
  const typed = pickCreate(
    empty,
    'schedule',
    {
      kind: 'repeat',
      rule: everySaturday,
      start: '2026-12-26',
    },
    ctx,
  );

  test('a typed repeat shows its first occurrence on the date chip', () => {
    expect(typed.values.schedule.date?.toString()).toBe('2026-12-26');
    expect(typed.repeat).toEqual({ rule: everySaturday, start: '2026-12-26' });
  });

  test('a day picked after the repeat moves only this occurrence: the start stays', () => {
    // Monday the 28th, as task detail would: the repeat still starts on Saturday the 26th.
    const next = pickCreate(typed, 'schedule', pickedDates(day('2026-12-28')), ctx);
    expect(next.values.schedule.date?.toString()).toBe('2026-12-28');
    expect(next.repeat).toEqual({ rule: everySaturday, start: '2026-12-26' });
  });

  test('a time picked after the repeat moves only this occurrence too', () => {
    const atTen = {
      ...typed.values.schedule,
      time: Temporal.PlainTime.from('10:00'),
    };
    const next = pickCreate(typed, 'schedule', pickedDates(atTen), ctx);
    expect(next.values.schedule.time?.toString()).toBe('10:00:00');
    expect(next.repeat).toEqual({ rule: everySaturday, start: '2026-12-26' });
  });

  test('a repeat result for another picker changes nothing', () => {
    expect(pickCreate(typed, 'deadline', { kind: 'repeat', rule: null }, ctx)).toEqual(typed);
  });

  test('No date drops the repeat; a typed one-off replaces it', () => {
    expect(pickCreate(typed, 'schedule', pickedDates(none), ctx).repeat).toBeNull();
    const oneOff = pickCreate(
      typed,
      'schedule',
      { kind: 'dates', value: day('2026-12-28'), replacesRepeat: true },
      ctx,
    );
    expect(oneOff.repeat).toBeNull();
    expect(oneOff.values.schedule.date?.toString()).toBe('2026-12-28');
  });

  test('a quick repeat moves the chip to the first occurrence it will be saved on', () => {
    // Every weekday, from Saturday the 26th: today, Thursday the 24th, is the first not passed.
    const saturday = { ...empty, values: { ...empty.values, schedule: day('2026-12-26') } };
    const weekdays: Recurrence = {
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      anchor: '2026-12-26',
    };
    const next = pickCreate(saturday, 'schedule', { kind: 'repeat', rule: weekdays }, ctx);
    expect(next.values.schedule.date?.toString()).toBe('2026-12-24');
    expect(next.repeat).toEqual({ rule: weekdays, start: '2026-12-24' });
    expect(pickCreate(next, 'schedule', { kind: 'repeat', rule: null }, ctx).repeat).toBeNull();
  });

  test('a deadline leaves the repeat alone', () => {
    const next = pickCreate(typed, 'deadline', pickedDates(day('2026-12-30')), ctx);
    expect(next.repeat).toEqual(typed.repeat);
    expect(next.values.deadline.date?.toString()).toBe('2026-12-30');
  });
});

describe('createTask with a repeat and a moved occurrence', () => {
  test('the occurrence is the repeat start and the schedule the day picked, in one action', async () => {
    const { replica, undo, listId } = await withFence();
    const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
    const everySaturday: Recurrence = {
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['sat'],
      anchor: '2026-12-26',
    };

    const result = await createTask(
      undo,
      replica,
      {
        listId,
        link: null,
        dates: { schedule: '2026-12-28' },
        repeat: { rule: everySaturday, start: '2026-12-26', ctx },
      },
      'Do laundry',
      '',
    );

    expect(result.ok).toBe(true);
    expect(titled(replica, 'Do laundry')[0]).toMatchObject({
      recurrence: everySaturday,
      occurrence: '2026-12-26',
      schedule: '2026-12-28',
    });
    await undo.undo();
    expect(titled(replica, 'Do laundry')).toHaveLength(0);
  });
});
