import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import {
  newId,
  readTitle,
  type Id,
  type Person,
  type Recurrence,
  type TitlePart,
} from '@tdl/domain';
import { MemoryStore, Replica, tagIdsOf } from '@tdl/sync';
import { beforeEach, describe, expect, test } from 'vitest';
import { createFakeServer } from '../../../../packages/sync/test/fake-transport.ts';
import {
  at,
  createList,
  createTask,
  grant,
  moveTask,
  setField,
} from '../../../../packages/sync/test/ops.ts';
import { titleLists } from '../display/task-detail-display.ts';
import { TitleDraft } from './title-draft.ts';
import {
  canChooseName,
  IN_TRASH_KEY,
  saveTitle,
  TitleBase,
  titleChange,
  titleOutcome,
  titleStart,
  type TitleChange,
} from './title-save.ts';

const neverExpire: Timers = { set: () => 0, clear: () => undefined };
// Thursday 24 December 2026, 12:00 in London.
const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };

const FRIDAY = '2026-12-25';
const everyMonday: Recurrence = {
  kind: 'fixed',
  unit: 'week',
  every: 1,
  weekdays: ['mon'],
  anchor: '2026-12-28',
};
const friday = { kind: 'date', value: FRIDAY, duration: null } as const;
const mondays = { kind: 'recurrence', rule: everyMonday, schedule: '2026-12-28' } as const;

const value = <T>(result: { ok: true; value: T } | { ok: false }): T => {
  if (!result.ok) throw new Error('refused');
  return result.value;
};

let server: ReturnType<typeof createFakeServer>;
let replica: Replica;
let undo: UndoController;
let store: MemoryStore;
let userId: Id;
let home: Id;
let garage: Id;
let taskId: Id;
let phone: Id;
let made: number;

const undoOf = (of: Replica): UndoController =>
  new UndoController({
    replica: of,
    server: () => new ServerApi({ baseUrl: 'http://localhost', token: 'tok' }),
    keyValue: new MemoryKeyValue(),
    durationMs: () => 4500,
    onError: (error) => {
      throw error;
    },
    timers: neverExpire,
  });

/** A task "Sweep floor" in "Home", another list "Garage", and a tag "phone". */
beforeEach(async () => {
  server = createFakeServer();
  userId = newId();
  store = new MemoryStore();
  replica = await Replica.open({
    store,
    transport: server.transport(userId),
    userId,
    deviceId: 'phone',
  });
  home = value(await replica.createList('Home'));
  garage = value(await replica.createList('Garage'));
  taskId = value(await replica.createTask(home, 'Sweep floor'));
  phone = value(await replica.createTag({ title: 'phone' }));
  undo = undoOf(replica);
  made = Date.now();
});

const task = (id: Id = taskId) => replica.state().tasks.get(id);
const tagTitles = (): string[] =>
  [...tagIdsOf(replica.state(), taskId)].map((id) => replica.state().tags.get(id)?.title ?? '?');

/** What the typing starts from: the task as it is now. */
const startNow = (id = taskId) => ({
  ...titleStart(replica, id),
  writer: replica.writer({ type: 'task', id }, 'title'),
});

/** Saves a change to the task as it is now, or as it was at `start`. */
const save = (change: Partial<TitleChange>, start = startNow()) =>
  saveTitle(undo, replica, start, { title: 'Sweep floor', ...change }, ctx, {
    ...start.basedOn,
    title: start.writer,
  });

/** Everything about the task and what was made with it that a refused or undone save must leave alone. */
const everything = () => ({
  task: task(),
  tags: tagTitles(),
  lists: [...replica.state().lists.keys()].sort(),
  allTags: [...replica.state().tags.keys()].sort(),
});

/** Another device sets a field, and it syncs here. Returns the operation's ID. */
async function arrives(...ops: Parameters<typeof server.seed>): Promise<void> {
  server.seed(...ops);
  await replica.sync();
}

/** The operation that the last edit of a field replaced. */
const replaced = (field: string): Id | null | undefined =>
  replica.history(taskId).findLast(({ change }) => 'field' in change && change.field === field)
    ?.replaces;

describe('saveTitle', () => {
  test('a title alone is a rename', async () => {
    expect(await save({ title: ' Sweep the floor ' })).toEqual({
      ok: true,
      value: 'Sweep the floor',
    });
    expect(task()?.title).toBe('Sweep the floor');
    expect(undo.held()?.notice).toEqual({
      key: 'undo.renamed',
      params: { title: 'Sweep the floor' },
    });
  });

  test.each<[string, Partial<TitleChange>, object]>([
    ['a schedule', { schedule: friday }, { schedule: FRIDAY }],
    [
      'a schedule with a length',
      {
        schedule: {
          kind: 'date',
          value: '2026-12-25T15:00+00:00[Europe/London]',
          duration: 'PT1H',
        },
      },
      { schedule: '2026-12-25T15:00+00:00[Europe/London]', duration: 'PT1H' },
    ],
    [
      'a repeat',
      { schedule: mondays },
      { recurrence: everyMonday, schedule: '2026-12-28', occurrence: '2026-12-28' },
    ],
    ['a deadline', { deadline: FRIDAY }, { deadline: FRIDAY }],
    ['a prioritize date', { prioritize: FRIDAY }, { prioritizeDate: FRIDAY }],
  ])('%s alone, with the title as it was', async (_, change, expected) => {
    const before = everything();

    expect(await save(change)).toEqual({ ok: true, value: 'Sweep floor' });

    expect(task()).toMatchObject({ title: 'Sweep floor', ...expected });
    expect(undo.held()?.notice).toEqual({
      key: 'undo.taskChanged',
      params: { title: 'Sweep floor' },
    });
    // The title itself didn't change, so its history doesn't say it did.
    expect(replaced('title')).toBeNull();
    await undo.undo();
    expect(everything()).toEqual(before);
  });

  test('a list, or a new one', async () => {
    const before = everything();
    await save({ listId: garage });
    expect(task()?.listId).toBe(garage);
    await undo.undo();
    expect(everything()).toEqual(before);

    await save({ newList: 'Shed' });
    expect(replica.state().lists.get(task()?.listId ?? '')?.title).toBe('Shed');
    await undo.undo();
    expect(everything()).toEqual(before);
  });

  test('tags, added to those it has, and a new one', async () => {
    const chores = value(await replica.createTag({ title: 'chores' }));
    await replica.addTag(taskId, chores);
    await save({ tags: { add: [phone], remove: [], create: ['weekly'] } });
    expect(tagTitles().sort()).toEqual(['chores', 'phone', 'weekly']);
  });

  test('all of it at once, with one Undo for all', async () => {
    const before = everything();

    const result = await save({
      title: 'Sweep the floor',
      newList: 'Shed',
      schedule: mondays,
      deadline: FRIDAY,
      prioritize: '2026-12-26',
      tags: { add: [phone], remove: [], create: ['weekly'] },
    });

    expect(result).toEqual({ ok: true, value: 'Sweep the floor' });
    expect(task()).toMatchObject({
      title: 'Sweep the floor',
      recurrence: everyMonday,
      deadline: FRIDAY,
      prioritizeDate: '2026-12-26',
    });
    expect(tagTitles().sort()).toEqual(['phone', 'weekly']);
    expect(undo.held()?.notice.key).toBe('undo.taskChanged');
    await undo.undo();
    expect(everything()).toEqual(before);
    expect(undo.held()).toBeNull();
  });

  test('a one-off date stops a repeat, and the length it had stays', async () => {
    await replica.setRecurrence(taskId, everyMonday, ctx);
    await replica.setTaskField(taskId, 'duration', 'PT2H');
    // Even one on the day it is on already.
    await save({ schedule: { kind: 'date', value: '2026-12-28', duration: null } });
    expect(task()).toMatchObject({ recurrence: null, schedule: '2026-12-28', duration: 'PT2H' });
  });

  test('what the task has already is no change', async () => {
    await replica.setRecurrence(taskId, everyMonday, ctx);
    await replica.setTaskField(taskId, 'deadline', FRIDAY);
    await replica.addTag(taskId, phone);
    await replica.sync();
    const has: Partial<TitleChange> = {
      listId: home,
      schedule: mondays,
      deadline: FRIDAY,
      tags: { add: [phone], remove: [], create: [] },
    };

    expect(await save(has)).toEqual({ ok: true, value: 'Sweep floor' });
    expect(undo.held()).toBeNull();
    expect(replica.pending()).toEqual([]);

    // With the title changed too, that's all there is to say.
    await save({ ...has, title: 'Sweep' });
    expect(undo.held()?.notice.key).toBe('undo.renamed');
  });

  test('an occurrence that was moved is put back by typing its repeat again', async () => {
    await replica.setRecurrence(taskId, everyMonday, ctx);
    await replica.setTaskField(taskId, 'schedule', '2026-12-29');
    await save({ schedule: mondays });
    expect(task()).toMatchObject({ schedule: '2026-12-28', occurrence: '2026-12-28' });
  });

  describe('all or nothing', () => {
    /** Nothing written, not even for a moment: what was held before stays too. */
    async function expectRefused(change: Partial<TitleChange>, code: string): Promise<void> {
      await undo.edit({ key: 'undo.linked' }, (options) =>
        replica.setTaskField(taskId, 'notes', 'x', options),
      );
      const before = everything();
      const pending = replica.pending();
      let changes = 0;
      const stop = replica.onChange(() => changes++);

      const result = await save({ title: 'Sweep', deadline: FRIDAY, ...change });

      stop();
      expect(result).toMatchObject({ ok: false, errors: [{ code }] });
      expect(everything()).toEqual(before);
      expect(replica.pending()).toEqual(pending);
      expect(changes).toBe(0);
      expect(undo.held()?.notice.key).toBe('undo.linked');
    }

    test('a repeat on a linked task', async () => {
      const other = value(await replica.createTask(home, 'Buy a broom'));
      await replica.addLink(other, taskId);
      await expectRefused({ schedule: mondays }, 'linked');
    });

    test('a title that is too long, or empty without its details', async () => {
      await expectRefused({ title: 'x'.repeat(501) }, 'too-long');
      await expectRefused({ title: ' ' }, 'required');
    });

    test('a list it cannot move to', async () => {
      await expectRefused({ listId: newId() }, 'forbidden');
    });

    test('a task that has gone', async () => {
      await replica.sync();
      const start = startNow();
      server.forget({ type: 'task', id: taskId });
      await replica.sync();
      expect(await save({ schedule: friday }, start)).toMatchObject({
        ok: false,
        errors: [{ code: 'forbidden' }],
      });
      expect(undo.held()).toBeNull();
    });

    test('one in the Trash keeps its details, though its title can still change', async () => {
      await replica.trashTask(taskId);
      await expectRefused({ schedule: friday }, 'invalid');
      expect(await save({ title: 'Sweep' })).toEqual({ ok: true, value: 'Sweep' });
      expect(replica.state().trash.tasks.get(taskId)?.title).toBe('Sweep');
    });

    test('one part refused only as it is written takes back the rest', async () => {
      const before = everything();
      const result = await save({
        title: 'Sweep',
        listId: garage,
        tags: { add: [phone], remove: [], create: ['weekly', 'x'.repeat(501)] },
      });
      expect(result).toMatchObject({ ok: false, errors: [{ code: 'too-long' }] });
      expect(everything()).toEqual(before);
      expect(undo.held()).toBeNull();
    });
  });

  test('a list shared with the user takes no task of theirs away from its owner', async () => {
    const [bob, bobs, fence] = [newId(), newId(), newId()];
    await arrives(
      createList(bobs, at(made, 'b'), bob),
      setField('list', bobs, 'title', 'Bob’s', at(made + 1, 'b'), bob),
      createTask(fence, bobs, at(made + 2, 'b'), bob),
      setField('task', fence, 'title', 'Paint fence', at(made + 3, 'b'), bob),
      grant(newId(), userId, { kind: 'list', id: bobs }, 'editor', at(made + 4, 'b'), bob),
    );
    const start = startNow(fence);
    for (const change of [{ listId: home }, { newList: 'Shed' }]) {
      expect(await save({ title: 'Paint fence', ...change }, start)).toMatchObject({
        ok: false,
        errors: [{ field: 'listId', code: 'forbidden' }],
      });
    }
    expect(task(fence)?.listId).toBe(bobs);
  });

  test('every write has started when it first waits, so a page that goes stores all or none', async () => {
    const saved = save({
      title: 'Sweep the floor',
      newList: 'Shed',
      schedule: friday,
      deadline: FRIDAY,
      tags: { add: [phone], remove: [], create: ['weekly'] },
    });
    // Nothing has been waited for yet. The page goes; what was under way reaches the store.
    const { held } = (await store.load()) ?? {};
    void saved;
    const fields = (held?.ops ?? []).map(({ meta, content }) => content?.field ?? meta?.kind);
    expect(fields).toEqual(
      expect.arrayContaining(['title', 'schedule', 'deadline', 'moveTask', 'createTagging']),
    );
    expect(fields.filter((field) => field === 'createTagging')).toHaveLength(2);
  });

  test('each field replaces the operation its typing started from', async () => {
    const other = newId();
    const [title, schedule] = [
      setField('task', taskId, 'title', 'Sweep', at(made + 1, 'laptop'), other),
      setField('task', taskId, 'schedule', '2026-12-30', at(made + 1, 'laptop'), other),
    ];
    await arrives(title, schedule);
    const start = startNow();
    await arrives(
      setField('task', taskId, 'title', 'Sweep it', at(made + 2, 'laptop'), other),
      setField('task', taskId, 'schedule', '2026-12-31', at(made + 2, 'laptop'), other),
    );

    await save({ title: 'Sweep floors', schedule: friday }, start);

    expect(task()).toMatchObject({ title: 'Sweep floors', schedule: FRIDAY });
    expect(replaced('title')).toBe(title.id);
    expect(replaced('schedule')).toBe(schedule.id);
  });

  test('a title that was not changed never undoes a rename from elsewhere', async () => {
    const start = startNow();
    await arrives(setField('task', taskId, 'title', 'Mop floor', at(made + 1, 'laptop'), newId()));
    // Only "friday" was typed.
    expect(await save({ title: 'Sweep floor', schedule: friday }, start)).toEqual({
      ok: true,
      value: 'Mop floor',
    });
    expect(task()).toMatchObject({ title: 'Mop floor', schedule: FRIDAY });
  });

  test('a task moved elsewhere meanwhile is moved on', async () => {
    const start = startNow();
    const shed = value(await replica.createList('Shed'));
    await arrives(moveTask(taskId, shed, at(made + 1, 'laptop'), newId()));
    await save({ listId: garage }, start);
    expect(task()?.listId).toBe(garage);
  });
});

describe('TitleBase', () => {
  /** A title being edited, read as the app does; `text` is typed over it, and isn't saved yet. */
  function typed(text: string) {
    const draft = new TitleDraft();
    draft.reset('Sweep floor', true);
    const base = new TitleBase(taskId);
    base.typing(replica, false);
    draft.type(text, text.length, 'other');
    const lists = (isUnsaved: boolean) =>
      titleLists(
        replica.state(),
        { userId },
        taskId,
        new Map<Id, Person>(),
        base.listIds(isUnsaved),
      );
    const read = () =>
      draft.read({
        lists: lists(true),
        tags: [],
        dates: { ...ctx, weekStart: 1, schedule: null },
        repeats: true,
      });
    return {
      base,
      lists,
      read,
      save: () => {
        const { title, parts, ambiguous } = read();
        const writer = replica.writer({ type: 'task', id: taskId }, 'title');
        return base.save(undo, replica, titleChange(title, parts, ambiguous), ctx, writer);
      },
    };
  }

  test('a list typed before the task went to the Trash elsewhere is refused, not saved as text', async () => {
    const { read, save } = typed('Sweep floor #Garage');
    await replica.trashTask(taskId);

    expect(read()).toMatchObject({ title: 'Sweep floor', parts: [{ kind: 'list' }] });
    expect(titleOutcome(await save())).toEqual({ refused: IN_TRASH_KEY });
    expect(replica.state().trash.tasks.get(taskId)?.title).toBe('Sweep floor');
  });

  test('one that several lists have can be chosen until the task is in the Trash, and is then refused', async () => {
    await replica.createList('Garage');
    const { read, save } = typed('Sweep floor #Garage');
    expect(canChooseName(replica, taskId)).toBe(true);
    await replica.trashTask(taskId);

    expect(read()).toMatchObject({ title: 'Sweep floor #Garage', ambiguous: [{ kind: 'list' }] });
    expect(canChooseName(replica, taskId)).toBe(false);
    expect(titleOutcome(await save())).toEqual({ refused: IN_TRASH_KEY });
    expect(replica.state().trash.tasks.get(taskId)?.title).toBe('Sweep floor');
  });

  test('outside the Trash, a page that goes away saves such a name as text', async () => {
    await replica.createList('Garage');
    const { save } = typed('Sweep floor #Garage');
    expect(titleOutcome(await save())).toEqual({ saved: 'Sweep floor #Garage' });
  });

  test('nothing can be chosen for a task that the user can only see, or that has gone', async () => {
    const [bob, bobs, theirs] = [newId(), newId(), newId()];
    await arrives(
      createList(bobs, at(made, 'b'), bob),
      grant(newId(), userId, { kind: 'list', id: bobs }, 'viewer', at(made + 1, 'b'), bob),
      createTask(theirs, bobs, at(made + 2, 'b'), bob),
    );
    expect(replica.state().tasks.has(theirs)).toBe(true);
    expect(canChooseName(replica, theirs)).toBe(false);
    expect(canChooseName(replica, newId())).toBe(false);
  });

  test('a save whose typing was never noted starts from the task as it is then', async () => {
    const base = new TitleBase(taskId);
    await replica.setTaskField(taskId, 'title', 'Mop floor');
    await base.save(undo, replica, { title: 'Mop floor', schedule: friday }, ctx, null);
    expect(task()).toMatchObject({ title: 'Mop floor', schedule: FRIDAY });
    expect(undo.held()?.notice.key).toBe('undo.taskChanged');

    // The typing that follows goes on from there, whatever is renamed elsewhere.
    base.typing(replica, true);
    await replica.setTaskField(taskId, 'title', 'Wash floor');
    await base.save(undo, replica, { title: 'Mop floor', deadline: FRIDAY }, ctx, null);
    expect(task()).toMatchObject({ title: 'Wash floor', deadline: FRIDAY });
  });

  test('so is one typed before the task moved to a list it cannot leave', async () => {
    const [bob, bobs] = [newId(), newId()];
    await arrives(
      createList(bobs, at(made, 'b'), bob),
      setField('list', bobs, 'title', 'Bob’s', at(made + 1, 'b'), bob),
      grant(newId(), userId, { kind: 'list', id: bobs }, 'editor', at(made + 2, 'b'), bob),
    );
    const { read, save } = typed('Sweep floor #Garage');
    value(await replica.moveTask(taskId, bobs));

    expect(read()).toMatchObject({ title: 'Sweep floor', parts: [{ kind: 'list' }] });
    expect(titleOutcome(await save())).toEqual({ refused: 'errors.forbidden' });
    expect(task()).toMatchObject({ title: 'Sweep floor', listId: bobs });
  });

  test('a list made meanwhile can be named, one renamed goes by its new name, one gone is text', async () => {
    const named = typed('Sweep floor #Shed');
    expect(named.read().parts).toEqual([]);
    await replica.createList('Shed');
    expect(named.read().parts).toHaveLength(1);

    const renamed = typed('Sweep floor #Barn');
    await replica.setListField(garage, 'title', 'Barn');
    await replica.trashTask(taskId);
    expect(renamed.read().parts).toMatchObject([{ kind: 'list', name: { id: garage } }]);
    await replica.trashList(garage);
    expect(renamed.read()).toMatchObject({ title: 'Sweep floor #Barn', parts: [] });
  });

  test('once the typing is saved or dropped, only the lists it can go to now count', async () => {
    const { lists } = typed('Sweep floor #Garage');
    await replica.trashTask(taskId);
    expect(
      lists(true)
        .map((list) => list.id)
        .sort(),
    ).toEqual([home, garage].sort());
    expect(lists(false)).toEqual([]);
  });

  test('the typing starts from the task at its first change, not at a later one', async () => {
    const base = new TitleBase(taskId);
    base.typing(replica, false);
    await replica.setTaskField(taskId, 'title', 'Mop floor');
    base.typing(replica, true);
    // As it was typed: only "friday".
    await base.save(undo, replica, { title: 'Sweep floor', schedule: friday }, ctx, null);
    expect(task()).toMatchObject({ title: 'Mop floor', schedule: FRIDAY });

    // Typing again once that is saved starts from the task as it is then.
    base.typing(replica, false);
    await base.save(undo, replica, { title: 'Sweep floor' }, ctx, null);
    expect(task()?.title).toBe('Sweep floor');
  });

  test('typing that went on during a save goes on from the title saved', async () => {
    const base = new TitleBase(taskId);
    base.typing(replica, false);
    await base.save(undo, replica, { title: 'Sweep floors' }, ctx, null);
    base.typing(replica, true);
    await replica.setTaskField(taskId, 'title', 'Mop floors');
    await base.save(undo, replica, { title: 'Sweep floors', schedule: friday }, ctx, null);
    expect(task()).toMatchObject({ title: 'Mop floors', schedule: FRIDAY });
  });

  test('a refused save leaves what the typing started from', async () => {
    const base = new TitleBase(taskId);
    base.typing(replica, false);
    const long = { title: 'x'.repeat(501) };
    expect(await base.save(undo, replica, long, ctx, null)).toMatchObject({ ok: false });
    await replica.setTaskField(taskId, 'title', 'Mop floor');
    await base.save(undo, replica, { title: 'Sweep floor', schedule: friday }, ctx, null);
    expect(task()?.title).toBe('Mop floor');
  });
});

test('what a save tells the box: the title to show, or why it was refused', () => {
  const refused = (field: string, code: 'invalid' | 'linked') =>
    titleOutcome({ ok: false, errors: [{ field, code }] });
  expect(titleOutcome({ ok: true, value: 'Sweep' })).toEqual({ saved: 'Sweep' });
  expect(refused('recurrence', 'linked')).toEqual({ refused: 'errors.linked' });
  expect(refused('schedule', 'invalid')).toEqual({ refused: 'errors.invalid' });
  // A task in the Trash.
  expect(refused('taskId', 'invalid')).toEqual({ refused: IN_TRASH_KEY });
});

test('what the parts of a title change', () => {
  const read = (text: string): { title: string; parts: TitlePart[] } =>
    readTitle(text, {
      lists: [{ id: 'home', title: 'Home' }],
      tags: [{ id: 'phone', title: 'phone' }],
      picked: [
        { start: 5, end: 12, kind: 'tag', name: { create: 'weekly' } },
        ...(text.includes('#Shed')
          ? [{ start: 13, end: 18, kind: 'list', name: { create: 'Shed' } } as const]
          : []),
      ],
      fresh: () => true,
      old: () => false,
      repeats: true,
      dates: { ...ctx, weekStart: 1, schedule: null },
    });
  const changeOf = (text: string): TitleChange => {
    const { title, parts } = read(text);
    return titleChange(title, parts);
  };

  expect(changeOf('Swim @weekly')).toEqual({
    title: 'Swim',
    tags: { add: [], remove: [], create: ['weekly'] },
  });
  expect(changeOf('Swim @weekly #Shed')).toMatchObject({ title: 'Swim', newList: 'Shed' });
  expect(
    changeOf('Swim @weekly #Home @phone friday by saturday prioritize on sunday'),
  ).toMatchObject({
    title: 'Swim',
    listId: 'home',
    tags: { add: ['phone'], create: ['weekly'] },
    schedule: friday,
    deadline: '2026-12-26',
    prioritize: '2026-12-27',
  });
});
