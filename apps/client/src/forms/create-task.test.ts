import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { newId, type Id, type Recurrence, type TitlePart, type Validated } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, tagIdsOf, type Transport } from '@tdl/sync';
import { describe, expect, test, vi } from 'vitest';
import { listIcon } from '../shell/list-icons.ts';
import {
  CreateEntry,
  createTask,
  linkTask,
  listChipOf,
  pickCreate,
  pickShown,
  typedList,
  withTyped,
  type CreateDates,
} from './create-task.ts';
import { pickedDates, type PickerValue } from './date-picker.ts';
import { TitleDraft } from './title-draft.ts';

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

/** A create box with a title typed in it, and the title without what was recognized in it. */
function typing<T = void>(
  create: ConstructorParameters<typeof CreateEntry<T>>[1],
  text = 'Buy milk',
) {
  const draft = new TitleDraft();
  draft.type(text, text.length, 'other');
  return { draft, entry: new CreateEntry<T>(draft, create) };
}

describe('CreateEntry', () => {
  test('adds the title and notes, then clears them for the next task', async () => {
    const created: Created[] = [];
    const { draft, entry } = typing((title, notes) => {
      created.push({ title, notes });
      return ok();
    });
    entry.notes = 'Semi-skimmed';

    expect(await entry.submit('Buy milk')).toBe('created');
    expect(created).toEqual([{ title: 'Buy milk', notes: 'Semi-skimmed' }]);
    expect(entry).toMatchObject({ notes: '', error: null });
    expect(draft.text).toBe('');
    // Nothing of the last task comes back with Ctrl+Z.
    expect(draft.undo()).toBe(false);
  });

  test('a blank title adds nothing and says a title is required', async () => {
    const { calls, create } = controlled();
    const { draft, entry } = typing(create, '   ');
    entry.notes = 'Something';

    expect(await entry.submit('   ')).toBe('invalid');
    expect(calls).toEqual([]);
    expect(entry).toMatchObject({ notes: 'Something', error: 'errors.required' });
    expect(draft.text).toBe('   ');
  });

  test('a title that is all details adds nothing, says so, and stays as typed', async () => {
    const { calls, create } = controlled();
    const { draft, entry } = typing(create, 'tomorrow');

    expect(await entry.submit('')).toBe('invalid');
    expect(calls).toEqual([]);
    expect(entry.error).toBe('errors.required');
    expect(draft.text).toBe('tomorrow');
  });

  test('a title over 500 characters without its details adds nothing and says it is too long', async () => {
    const long = 'a'.repeat(501);
    const { entry } = typing(ok, long);

    expect(await entry.submit(long)).toBe('invalid');
    expect(entry.error).toBe('errors.too-long');

    const fits = typing(ok, `${'a'.repeat(500)} tomorrow`);
    expect(await fits.entry.submit('a'.repeat(500))).toBe('created');
  });

  test('what submit is given goes to create, as it was then', async () => {
    const lists: string[] = [];
    const { entry } = typing<string>((_title, _notes, listId) => {
      lists.push(listId);
      return ok();
    });

    await entry.submit('Buy milk', 'groceries');

    expect(lists).toEqual(['groceries']);
  });

  test('typing clears the error', async () => {
    const { entry } = typing(ok, '');
    await entry.submit('');
    expect(entry.error).toBe('errors.required');

    entry.typed();

    expect(entry.error).toBeNull();
  });

  test('titles added quickly are created one after another, in order', async () => {
    const pending = controlled();
    const { draft, entry } = typing(pending.create);

    const first = entry.submit('Buy milk');
    // The box is ready for the next title at once.
    expect(draft.text).toBe('');
    draft.type('Buy eggs', 8, 'other');
    const second = entry.submit('Buy eggs');
    await Promise.resolve();
    expect(pending.calls.map((call) => call.title)).toEqual(['Buy milk']);

    pending.finish();
    expect(await first).toBe('created');
    await Promise.resolve();
    expect(pending.calls.map((call) => call.title)).toEqual(['Buy milk', 'Buy eggs']);
    pending.finish();
    expect(await second).toBe('created');
  });

  const refused: Validated<unknown> = {
    ok: false,
    errors: [{ field: 'listId', code: 'forbidden' }],
  };

  test('a refused create puts the title back as typed, with what was dismissed in it', async () => {
    const dates = {
      now: Temporal.Instant.from('2026-12-24T12:00:00Z'),
      timeZone: 'Europe/London',
      weekStart: 1,
      schedule: null,
    };
    const context = { lists: [], tags: [], repeats: true, dates };
    const { draft, entry } = typing(() => Promise.resolve(refused), 'Call Monday club tomorrow');
    entry.notes = 'Semi-skimmed';
    const counted = () =>
      draft.read(context).parts.map(({ start, end }) => draft.text.slice(start, end));
    expect(counted()).toEqual(['tomorrow']);
    const [tomorrow] = draft.read(context).parts;
    if (tomorrow === undefined) expect.fail('nothing recognized');
    draft.dismiss(tomorrow, null);
    expect(counted()).toEqual(['Monday']);

    expect(await entry.submit('Call club tomorrow')).toBe('failed');

    expect(draft.text).toBe('Call Monday club tomorrow');
    expect(counted()).toEqual(['Monday']);
    expect(entry).toMatchObject({ notes: 'Semi-skimmed', error: 'errors.forbidden' });
  });

  test('a refused create leaves something new that was typed', async () => {
    const pending = controlled();
    const { draft, entry } = typing(pending.create);
    const result = entry.submit('Buy milk');
    draft.type('Buy eggs', 8, 'other');
    await Promise.resolve();
    pending.finish(refused);

    expect(await result).toBe('failed');
    expect(draft.text).toBe('Buy eggs');
    expect(entry.error).toBe('errors.forbidden');
  });

  test('a create that throws is reported like a refusal', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { draft, entry } = typing(() => Promise.reject(new Error('disk full')));

    expect(await entry.submit('Buy milk')).toBe('failed');
    expect(draft.text).toBe('Buy milk');
    expect(entry.error).toBe('errors.unknown');
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  test('reset empties the box and its error', async () => {
    const { draft, entry } = typing(ok);
    await entry.submit('');
    entry.notes = 'x';

    entry.reset();

    expect(entry).toMatchObject({ notes: '', error: null });
    expect(draft.text).toBe('');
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

describe('createTask in a new list', () => {
  const listsOf = (replica: Replica) =>
    [...replica.state().lists.values()].map((list) => list.title).sort();

  test('makes the list with the task, in one action that Undo takes back whole', async () => {
    const { replica, undo, listId } = await withFence();
    const pendingBefore = replica.pending().length;

    const target = { listId, newList: 'Garage', link: null };
    const result = await createTask(undo, replica, target, 'Sweep floor', '');

    expect(result.ok).toBe(true);
    expect(listsOf(replica)).toEqual(['Garage', 'House']);
    const [sweep] = titled(replica, 'Sweep floor');
    expect(replica.state().lists.get(sweep?.listId ?? '')?.title).toBe('Garage');
    expect(undo.held()).toMatchObject({ notice: { key: 'undo.taskCreated' } });

    await undo.undo();

    expect(listsOf(replica)).toEqual(['House']);
    expect(titled(replica, 'Sweep floor')).toEqual([]);
    expect(replica.pending()).toHaveLength(pendingBefore);
  });

  test('refused, neither the list nor the task stays', async () => {
    const { replica, undo, listId } = await withFence();
    const link = { taskId: 'missing', side: 'prerequisite' as const };

    const target = { listId, newList: 'Garage', link };
    const result = await createTask(undo, replica, target, 'Sweep floor', '');

    expect(result).toEqual({ ok: false, errors: [{ field: 'link', code: 'forbidden' }] });
    expect(listsOf(replica)).toEqual(['House']);
    expect(titled(replica, 'Sweep floor')).toEqual([]);
    expect(undo.held()).toBeNull();
  });

  test('a list that is refused makes no task either', async () => {
    const { replica, undo, listId } = await withFence();

    const target = { listId, newList: ' ', link: null };
    const result = await createTask(undo, replica, target, 'Sweep floor', '');

    expect(result).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
    expect(titled(replica, 'Sweep floor')).toEqual([]);
  });

  test('the list, task, tags, dates and repeat are all on their way to storage when it first waits', async () => {
    const { store, replica, undo, listId } = await withFence();
    const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
    const daily: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-24' };
    const written: unknown[] = [];
    const putHeld = store.putHeld.bind(store);
    store.putHeld = (action, ops) => {
      written.push(...ops.map((op) => op.meta?.kind ?? op.content?.field));
      return putHeld(action, ops);
    };

    const creating = createTask(
      undo,
      replica,
      {
        listId,
        newList: 'Garage',
        link: null,
        tags: { add: [], remove: [], create: ['garden'] },
        dates: { schedule: '2026-12-26', deadline: '2026-12-30' },
        repeat: { rule: daily, start: '2026-12-24', ctx },
      },
      'Sweep floor',
      '',
    );

    expect(written).toEqual([
      ...['createList', 'title', 'createTask', 'title'],
      ...['createTag', 'title', 'createTagging'],
      ...['schedule', 'deadline'],
      ...['recurrence', 'schedule', 'occurrence'],
      // This occurrence, moved off the repeat's start.
      'schedule',
    ]);
    expect((await creating).ok).toBe(true);
    expect(titled(replica, 'Sweep floor')[0]).toMatchObject({
      schedule: '2026-12-26',
      occurrence: '2026-12-24',
      deadline: '2026-12-30',
      recurrence: daily,
    });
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

describe('values typed in the title, over those picked', () => {
  // Thursday 24 December 2026, 12:00 in London.
  const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
  const none: PickerValue = { date: null, time: null, duration: null };
  const day = (text: string): PickerValue => ({ ...none, date: Temporal.PlainDate.from(text) });
  const nothing: CreateDates = {
    values: { schedule: none, deadline: none, prioritize: none },
    repeat: null,
  };
  const pickedFriday: CreateDates = {
    ...nothing,
    values: { ...nothing.values, schedule: day('2026-12-25') },
  };
  const days = ({ values }: CreateDates) =>
    Object.fromEntries(Object.entries(values).map(([kind, v]) => [kind, v.date?.toString()]));

  /** The parts of a title, read as the dialog does with `schedule` picked. */
  const parts = (text: string, schedule: string | null = null) => {
    const draft = new TitleDraft();
    draft.type(text, text.length, 'other');
    const dates = { ...ctx, weekStart: 1, schedule };
    return draft.read({ lists: [], tags: [], repeats: true, dates }).parts;
  };

  test('each typed date shows over the one picked, which stays as picked', () => {
    const typed = parts('Paint tomorrow by monday prioritize on friday');
    const shown = withTyped(pickedFriday, typed, ctx);
    expect(days(shown)).toEqual({
      schedule: '2026-12-25',
      deadline: '2026-12-28',
      prioritize: '2026-12-25',
    });
    const pickedMonday = { ...nothing, values: { ...nothing.values, schedule: day('2026-12-28') } };
    expect(days(withTyped(pickedMonday, parts('Paint tomorrow'), ctx)).schedule).toBe('2026-12-25');
    // Dismissed or deleted, what was picked shows again.
    expect(days(pickedMonday).schedule).toBe('2026-12-28');
    expect(withTyped(pickedMonday, [], ctx)).toEqual(pickedMonday);
  });

  test('a typed date without a length keeps the one picked, and one with a length replaces it', () => {
    const hour = { ...day('2026-12-28'), duration: Temporal.Duration.from('PT1H') };
    const picked = { ...nothing, values: { ...nothing.values, schedule: hour } };
    const length = (text: string) =>
      withTyped(picked, parts(text), ctx).values.schedule.duration?.toString();
    expect(length('Paint tomorrow')).toBe('PT1H');
    expect(length('Paint tomorrow for 30m')).toBe('PT30M');
  });

  test('a typed repeat shows its first occurrence, and dismissed the picked date shows again', () => {
    const shown = withTyped(pickedFriday, parts('Mow every saturday'), ctx);
    expect(days(shown).schedule).toBe('2026-12-26');
    expect(shown.repeat).toMatchObject({ rule: { weekdays: ['sat'] }, start: '2026-12-26' });
    expect(withTyped(pickedFriday, [], ctx).repeat).toBeNull();
  });

  test('"every week" takes its day from the date picked', () => {
    const shown = withTyped(pickedFriday, parts('Mow every week', '2026-12-25'), ctx);
    expect(days(shown).schedule).toBe('2026-12-25');
    expect(shown.repeat?.rule).toMatchObject({ kind: 'fixed', unit: 'week', weekdays: ['fri'] });
  });

  test('a typed one-off date replaces a picked repeat', () => {
    const daily: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-24' };
    const picked = { ...pickedFriday, repeat: { rule: daily, start: '2026-12-25' } };
    expect(withTyped(picked, parts('Mow monday'), ctx).repeat).toBeNull();
  });

  test('a time picked while a typed date shows is added to it, and it is the picked value then', () => {
    const shown = withTyped(pickedFriday, parts('Paint monday by tuesday'), ctx);
    const atThree = { ...shown.values.schedule, time: Temporal.PlainTime.from('15:00') };

    const picked = pickShown(pickedFriday, shown, 'schedule', pickedDates(atThree), ctx);

    expect(days(picked).schedule).toBe('2026-12-28');
    expect(picked.values.schedule.time?.toString()).toBe('15:00:00');
    // The typed deadline isn't picked by that: dismissed, it goes.
    expect(days(picked).deadline).toBeUndefined();
  });

  test('a day picked while a typed repeat shows moves only this occurrence', () => {
    const shown = withTyped(nothing, parts('Mow every saturday'), ctx);
    const picked = pickShown(nothing, shown, 'schedule', pickedDates(day('2026-12-28')), ctx);
    expect(days(picked).schedule).toBe('2026-12-28');
    expect(picked.repeat).toMatchObject({ start: '2026-12-26' });

    // Another field picked leaves the repeat to the title.
    const deadline = pickShown(nothing, shown, 'deadline', pickedDates(day('2026-12-28')), ctx);
    expect(deadline.repeat).toBeNull();
    expect(days(deadline)).toMatchObject({ schedule: undefined, deadline: '2026-12-28' });
  });

  test('the list typed is one there is, or one to create', () => {
    const at = { start: 0, end: 5 };
    expect(typedList([])).toBeNull();
    expect(typedList([{ ...at, kind: 'list', name: { id: 'home' } }])).toEqual({ id: 'home' });
    expect(typedList([{ ...at, kind: 'list', name: { create: 'Garage' } }])).toEqual({
      create: 'Garage',
    });
  });
});

describe('listChipOf', () => {
  const home = { id: 'home', title: 'Home', icon: 'home', color: '#000000' };
  const work = { id: 'work', title: 'Work', icon: 'work', color: '#ffffff' };
  const typed = (name: { id: Id } | { create: string }): TitlePart[] => [
    { start: 0, end: 5, kind: 'list', name },
  ];

  test('the list picked, unless one is typed in the title', () => {
    expect(listChipOf([home, work], 'home', [])).toEqual(home);
    expect(listChipOf([home, work], 'home', typed({ id: 'work' }))).toEqual(work);
  });

  test('a new list has the default icon, and no color of its own', () => {
    expect(listChipOf([home], 'home', typed({ create: 'Garage' }))).toEqual({
      title: 'Garage',
      icon: listIcon(''),
      color: undefined,
    });
  });

  test('no chip for a list that is gone, or none', () => {
    expect(listChipOf([home], 'work', [])).toBeNull();
    expect(listChipOf([home], null, [])).toBeNull();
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
