import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { newId, type Id, type TitlePart } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, tagIdsOf, type Transport } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import type { TagChip } from '../display/task-display.ts';
import { tagIcon } from '../shell/list-icons.ts';
import {
  ChosenTags,
  chosenTagChips,
  enterRow,
  movePick,
  pickerRows,
  saveTags,
  tagOptions,
  titleError,
  TagSelection,
  withTypedTags,
} from './tag-picker.ts';

const chip = (id: Id, title: string): TagChip => ({
  id,
  title,
  icon: '',
  color: '#000000',
  textColor: '#ffffff',
});
const errands = chip('errands', 'Errands');
const phone = chip('phone', 'Phone');
const house = chip('house', 'House errands');
const tags = [errands, phone, house];

describe('tagOptions', () => {
  test('nothing typed shows every tag, and offers to create none', () => {
    expect(tagOptions(tags, '')).toEqual({ shown: tags, create: null });
    expect(tagOptions(tags, '  ')).toEqual({ shown: tags, create: null });
  });

  test('matches anywhere in the title, ignoring case, spaces around it and how it is composed', () => {
    expect(tagOptions(tags, ' ERRAND ').shown).toEqual([errands, house]);
    const cafe = chip('cafe', 'Caf\u00e9 visits');
    expect(tagOptions([cafe], 'cafe\u0301').shown).toEqual([cafe]);
  });

  test('offers to create what was typed, trimmed, unless a tag has that title', () => {
    expect(tagOptions(tags, ' garden ').create).toBe('garden');
    expect(tagOptions(tags, 'errand').create).toBe('errand');
    expect(tagOptions(tags, 'ERRANDS').create).toBeNull();
  });

  test('offers no title that a tag cannot have', () => {
    expect(tagOptions(tags, 'a'.repeat(501)).create).toBeNull();
  });

  test('says why a title is refused, but not while nothing is typed', () => {
    expect(titleError('a'.repeat(501))).toBe('errors.too-long');
    expect(titleError('garden')).toBeNull();
    expect(titleError('  ')).toBeNull();
  });

  test('two tags with one title both show', () => {
    const other = chip('errands-2', 'errands');
    expect(tagOptions([errands, other], 'errands')).toEqual({
      shown: [errands, other],
      create: null,
    });
  });
});

describe('TagSelection', () => {
  test('ticking and unticking is no change', () => {
    const selection = new TagSelection(new Set(['phone']));
    selection.toggle('errands');
    selection.toggle('errands');
    selection.toggle('phone');
    selection.toggle('phone');
    expect(selection.changes()).toBeNull();
  });

  test('says only what the user changed, not the tags the task had', () => {
    const selection = new TagSelection(new Set(['phone', 'house']));
    selection.toggle('phone');
    selection.toggle('errands');
    expect(selection.isChosen('phone')).toBe(false);
    expect(selection.isChosen('house')).toBe(true);
    expect(selection.isChosen('errands')).toBe(true);
    expect(selection.changes()).toEqual({ add: ['errands'], remove: ['phone'], create: [] });
  });

  test('the set it started from changing later is not a change of the user', () => {
    const initial = new Set(['phone']);
    const selection = new TagSelection(initial);
    initial.add('errands');
    expect(selection.changes()).toBeNull();
  });

  test('a new tag is chosen once, and can be dropped again', () => {
    const selection = new TagSelection(new Set());
    selection.create('garden');
    selection.create('Garden');
    expect(selection.changes()).toEqual({ add: [], remove: [], create: ['garden'] });
    selection.drop('garden');
    expect(selection.changes()).toBeNull();
  });
});

describe('pickerRows', () => {
  test('the tags that match, the new ones that match, then the offer to create', () => {
    const selection = new TagSelection(new Set(['phone']));
    selection.create('garden');
    expect(pickerRows(tags, selection, '')).toEqual([
      { kind: 'tag', key: 'errands', tag: errands, chosen: false, place: null },
      { kind: 'tag', key: 'phone', tag: phone, chosen: true, place: null },
      { kind: 'tag', key: 'house', tag: house, chosen: false, place: null },
      { kind: 'new', key: 'new:garden', title: 'garden' },
    ]);
    expect(pickerRows(tags, selection, 'gard')).toEqual([
      { kind: 'new', key: 'new:garden', title: 'garden' },
      { kind: 'create', key: 'create', title: 'gard' },
    ]);
  });

  test("tags with the same title, ignoring case, are numbered in the user's order", () => {
    const twin = { ...errands, id: 'twin', title: 'errands' };
    const places = (query: string) =>
      pickerRows([twin, phone, errands], new TagSelection(new Set()), query).map((row) =>
        row.kind === 'tag' ? [row.key, row.place] : row.kind,
      );
    expect(places('')).toEqual([
      ['twin', { index: 1, count: 2 }],
      ['phone', null],
      ['errands', { index: 2, count: 2 }],
    ]);
    expect(places('err')).toEqual([
      ['twin', { index: 1, count: 2 }],
      ['errands', { index: 2, count: 2 }],
      'create',
    ]);
  });

  test('a new tag is not offered again', () => {
    const selection = new TagSelection(new Set());
    selection.create('garden');
    expect(pickerRows(tags, selection, 'GARDEN').map((row) => row.kind)).toEqual(['new']);
  });
});

describe('enterRow', () => {
  const rowsFor = (query: string, all = tags) =>
    enterRow(pickerRows(all, new TagSelection(new Set()), query), query)?.key ?? null;

  test('Enter in the search box picks the first match, or creates when nothing matches', () => {
    expect(rowsFor('err')).toBe('errands');
    expect(rowsFor('garden')).toBe('create');
  });

  test('a tag with exactly that title goes first', () => {
    expect(rowsFor('errands', [house, errands])).toBe('errands');
  });

  test('nothing typed picks nothing', () => {
    expect(rowsFor('')).toBeNull();
    expect(rowsFor('  ')).toBeNull();
  });
});

describe('movePick', () => {
  test('down goes from the search box (-1) through the rows, and stops at the last', () => {
    expect(movePick(-1, 3, 'ArrowDown')).toBe(0);
    expect(movePick(1, 3, 'ArrowDown')).toBe(2);
    expect(movePick(2, 3, 'ArrowDown')).toBe(2);
    expect(movePick(-1, 0, 'ArrowDown')).toBe(-1);
  });

  test('up goes back to the search box', () => {
    expect(movePick(2, 3, 'ArrowUp')).toBe(1);
    expect(movePick(0, 3, 'ArrowUp')).toBe(-1);
  });

  test('Home and End go to the first and last row, but in the box they move the cursor', () => {
    expect(movePick(1, 3, 'Home')).toBe(0);
    expect(movePick(1, 3, 'End')).toBe(2);
    expect(movePick(-1, 3, 'Home')).toBeNull();
    expect(movePick(-1, 3, 'End')).toBeNull();
    expect(movePick(1, 3, 'a')).toBeNull();
    // Up in the box moves nothing.
    expect(movePick(-1, 3, 'ArrowUp')).toBeNull();
  });
});

const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};
const neverExpire: Timers = { set: () => 0, clear: () => undefined };

/** A task "Paint fence", and the tags Errands and Phone, on a device that stays offline. */
async function setUp() {
  const store = new MemoryStore();
  const open = () => Replica.open({ store, transport: offline, userId: 'me', deviceId: 'phone' });
  const first = await open();
  const value = <T>(result: { ok: true; value: T } | { ok: false }): T => {
    if (!result.ok) throw new Error('refused');
    return result.value;
  };
  const listId = value(await first.createList('House'));
  const taskId = value(await first.createTask(listId, 'Paint fence'));
  const errandsId = value(await first.createTag({ title: 'Errands' }));
  const phoneId = value(await first.createTag({ title: 'Phone' }));
  const undoOf = (replica: Replica) =>
    new UndoController({
      replica,
      server: () => new ServerApi({ baseUrl: 'http://localhost', token: 'tok' }),
      keyValue: new MemoryKeyValue(),
      durationMs: () => 4500,
      onError: (error) => {
        throw error;
      },
      timers: neverExpire,
    });
  return { store, open, replica: first, undo: undoOf(first), undoOf, taskId, errandsId, phoneId };
}

const titlesOn = (replica: Replica, taskId: Id): string[] =>
  [...tagIdsOf(replica.state(), taskId)]
    .map((id) => replica.state().tags.get(id)?.title ?? '?')
    .sort();

describe('saveTags', () => {
  test('adds, removes and creates as one action with one notice, and Undo reverts all of it', async () => {
    const { replica, undo, taskId, errandsId, phoneId } = await setUp();
    await replica.addTag(taskId, phoneId);

    const result = await saveTags(undo, replica, taskId, {
      add: [errandsId],
      remove: [phoneId],
      create: ['garden'],
    });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(titlesOn(replica, taskId)).toEqual(['Errands', 'garden']);
    expect(undo.held()).toMatchObject({
      kind: 'edit',
      notice: { key: 'undo.tagsChanged', params: { title: 'Paint fence' } },
    });

    await undo.undo();

    expect(titlesOn(replica, taskId)).toEqual(['Phone']);
    expect([...replica.state().tags.values()].map((tag) => tag.title).sort()).toEqual([
      'Errands',
      'Phone',
    ]);
  });

  test('a tag added elsewhere while the picker was open stays', async () => {
    const { replica, undo, taskId, errandsId, phoneId } = await setUp();
    const selection = new TagSelection(tagIdsOf(replica.state(), taskId));
    selection.toggle(errandsId);
    await replica.addTag(taskId, phoneId);

    const changes = selection.changes();
    if (changes === null) expect.fail('no changes');
    await saveTags(undo, replica, taskId, changes);

    expect(titlesOn(replica, taskId)).toEqual(['Errands', 'Phone']);
  });

  test('a tag deleted meanwhile is skipped, and the rest is saved', async () => {
    const { replica, undo, taskId, errandsId, phoneId } = await setUp();
    await replica.addTag(taskId, phoneId);
    await replica.deleteTag(phoneId);
    const gone = newId();

    const result = await saveTags(undo, replica, taskId, {
      add: [gone, errandsId],
      remove: [phoneId],
      create: [],
    });

    expect(result.ok).toBe(true);
    expect(titlesOn(replica, taskId)).toEqual(['Errands']);
  });

  test('nothing left to change shows no notice', async () => {
    const { replica, undo, taskId } = await setUp();
    const result = await saveTags(undo, replica, taskId, {
      add: [newId()],
      remove: [],
      create: [],
    });
    expect(result.ok).toBe(true);
    expect(undo.held()).toBeNull();
  });

  test('two taggings of one tag both go', async () => {
    const { store, open, undoOf, taskId, phoneId } = await setUp();
    // As two devices would each have made one.
    await store.putPending(
      [1, 2].map((n) => ({
        id: newId(),
        action: newId(),
        hlc: `${String(Date.now() + n).padStart(15, '0')}:000000:device-${n}`,
        record: { type: 'tagging' as const, id: newId() },
        meta: { kind: 'createTagging' as const, taskId, tagId: phoneId },
        content: null,
      })),
    );
    const replica = await open();
    expect(replica.state().taggings.size).toBe(2);

    await saveTags(undoOf(replica), replica, taskId, { add: [], remove: [phoneId], create: [] });

    expect(replica.state().taggings.size).toBe(0);
  });

  test("a task that can't be changed any more keeps its tags, and nothing is created", async () => {
    const { replica, undo, taskId, errandsId } = await setUp();
    await replica.trashTask(taskId);

    const result = await saveTags(undo, replica, taskId, {
      add: [errandsId],
      remove: [],
      create: ['garden'],
    });

    expect(result.ok).toBe(false);
    expect(undo.held()).toBeNull();
    expect(replica.state().tags.size).toBe(2);
  });

  test('ticks are on their way to storage at once, for a page about to go', async () => {
    const { store, replica, undo, taskId, errandsId, phoneId } = await setUp();
    const writes: number[] = [];
    const putHeld = store.putHeld.bind(store);
    store.putHeld = (action, ops) => {
      writes.push(ops.length);
      return putHeld(action, ops);
    };

    const saving = saveTags(undo, replica, taskId, {
      add: [errandsId, phoneId],
      remove: [],
      create: ['garden'],
    });

    // Before anything is awaited: both tags, the new one, and its place on the task.
    expect(writes).toHaveLength(4);
    await saving;
    expect(titlesOn(replica, taskId)).toEqual(['Errands', 'Phone', 'garden']);
  });
});

describe('a new tag whose title another tag has by the time it is saved', () => {
  const garden = { add: [], remove: [], create: ['garden'] };

  test('is that tag, ignoring case, and none is made', async () => {
    const { replica, undo, taskId } = await setUp();
    // Chosen as new, and then another device's arrives.
    const synced = await replica.createTag({ title: 'Garden' });
    if (!synced.ok) expect.fail('no tag');

    await saveTags(undo, replica, taskId, garden);

    expect([...tagIdsOf(replica.state(), taskId)]).toEqual([synced.value]);
    expect(replica.state().tags.size).toBe(3);
    await undo.undo();
    expect(titlesOn(replica, taskId)).toEqual([]);
    expect(replica.state().tags.has(synced.value)).toBe(true);
  });

  test('is made anew when the one there is just being undone', async () => {
    const { replica, undo, taskId } = await setUp();
    await saveTags(undo, replica, taskId, garden);

    // Not awaited: the first tag is still in the state.
    const undoing = undo.undo();
    await saveTags(undo, replica, taskId, garden);
    await undoing;

    expect(titlesOn(replica, taskId)).toEqual(['garden']);
    expect(replica.state().tags.size).toBe(3);
  });
});

describe('saveTags when device storage fails partway', () => {
  test('puts none of the ticks on the task, and trying again creates the new tag once', async () => {
    const { store, replica, undo, taskId, errandsId } = await setUp();
    const putHeld = store.putHeld.bind(store);
    let writes = 0;
    store.putHeld = (action, ops) => {
      writes += 1;
      // The second is the new tag; the first put Errands on the task.
      return writes === 2 ? Promise.reject(new Error('disk-full')) : putHeld(action, ops);
    };
    const changes = { add: [errandsId], remove: [], create: ['garden'] };

    await expect(saveTags(undo, replica, taskId, changes)).rejects.toThrow('disk-full');
    expect(titlesOn(replica, taskId)).toEqual([]);
    expect(undo.held()).toBeNull();

    expect(await saveTags(undo, replica, taskId, changes)).toEqual({ ok: true, value: undefined });
    expect(titlesOn(replica, taskId)).toEqual(['Errands', 'garden']);
    expect(replica.state().tags.size).toBe(3);
  });
});

describe('ChosenTags', () => {
  test('starts with the tags given, and offers them ticked in the picker', () => {
    const chosen = new ChosenTags();
    expect(chosen.changes()).toBeNull();
    chosen.reset(['phone'], []);
    expect(chosen.changes()).toEqual({ add: ['phone'], remove: [], create: [] });
    expect(chosen.selection().isChosen('phone')).toBe(true);
  });

  test('takes what the picker chose, new tags included; removing drops one', () => {
    const chosen = new ChosenTags();
    chosen.reset(['phone'], []);
    const selection = chosen.selection();
    selection.toggle('phone');
    selection.toggle('errands');
    selection.create('garden');
    chosen.choose(selection.changes());
    expect(chosen.changes()).toEqual({ add: ['errands'], remove: [], create: ['garden'] });
    // Opened again, the new tag is still ticked, and can be unticked.
    const again = chosen.selection();
    expect(again.created()).toEqual(['garden']);
    again.drop('garden');
    chosen.choose(again.changes());
    expect(chosen.changes()).toEqual({ add: ['errands'], remove: [], create: [] });
    chosen.remove('errands');
    expect(chosen.changes()).toBeNull();
  });

  test('taking them for a task clears them for the next, but for the tag of the page', () => {
    const chosen = new ChosenTags();
    chosen.reset(['phone'], []);
    const selection = chosen.selection();
    selection.toggle('errands');
    selection.create('garden');
    chosen.choose(selection.changes());

    expect(chosen.take()).toEqual({ add: ['phone', 'errands'], remove: [], create: ['garden'] });
    // The new tag was made for that task alone.
    expect(chosen.changes()).toEqual({ add: ['phone'], remove: [], create: [] });
  });

  test("tags that come with this task only (a subtask's) are not kept for the next", () => {
    const chosen = new ChosenTags();
    chosen.reset([], ['errands']);
    expect(chosen.take()).toEqual({ add: ['errands'], remove: [], create: [] });
    expect(chosen.changes()).toBeNull();
  });

  test('if adding fails they come back, unless others were chosen meanwhile', () => {
    const chosen = new ChosenTags();
    chosen.reset(['phone'], []);
    const withNew = chosen.selection();
    withNew.create('garden');
    chosen.choose(withNew.changes());
    const taken = chosen.take();
    chosen.restore(taken);
    expect(chosen.changes()).toEqual({ add: ['phone'], remove: [], create: ['garden'] });

    const again = chosen.take();
    const selection = chosen.selection();
    selection.toggle('errands');
    chosen.choose(selection.changes());
    chosen.restore(again);
    expect(chosen.changes()).toEqual({ add: ['phone', 'errands'], remove: [], create: [] });
  });

  test('a page tag unticked for one task stays off if adding that task fails', () => {
    const chosen = new ChosenTags();
    chosen.reset(['phone'], []);
    chosen.remove('phone');
    const taken = chosen.take();
    expect(taken).toBeNull();
    chosen.restore(taken);
    expect(chosen.changes()).toBeNull();
  });

  test('closing the picker without a change is not choosing others', () => {
    const chosen = new ChosenTags();
    chosen.reset([], ['errands']);
    const taken = chosen.take();
    chosen.choose(chosen.selection().changes());
    chosen.restore(taken);
    expect(chosen.changes()).toEqual({ add: ['errands'], remove: [], create: [] });
  });
});

describe('ChosenTags with tags typed in the title', () => {
  const typed = (name: { id: Id } | { create: string }, start: number): TitlePart => ({
    start,
    end: start + 1,
    kind: 'tag',
    name,
  });
  const inPhone = typed({ id: 'phone' }, 4);
  const inAttic = typed({ create: 'attic' }, 9);
  const parts = [inPhone, inAttic];
  const list: TitlePart = { start: 1, end: 2, kind: 'list', name: { id: 'home' } };

  test('the picker shows them ticked, beside those chosen', () => {
    const chosen = new ChosenTags();
    chosen.reset(['errands'], []);
    const selection = chosen.selection([list, ...parts]);
    expect(tags.filter(({ id }) => selection.isChosen(id))).toEqual([errands, phone]);
    expect(selection.created()).toEqual(['attic']);
  });

  test('left ticked, they stay in the title and are not chosen as well', () => {
    const chosen = new ChosenTags();
    chosen.reset(['errands'], []);
    expect(chosen.choose(chosen.selection(parts).changes(), parts)).toEqual([]);
    expect(chosen.changes()).toEqual({ add: ['errands'], remove: [], create: [] });

    const selection = chosen.selection(parts);
    selection.toggle('house');
    expect(chosen.choose(selection.changes(), parts)).toEqual([]);
    expect(chosen.changes()).toEqual({ add: ['errands', 'house'], remove: [], create: [] });
  });

  test('unticked, they are the parts to leave as text, wherever they were typed', () => {
    const chosen = new ChosenTags();
    const selection = chosen.selection(parts);
    selection.toggle('phone');
    selection.drop('attic');
    const again = typed({ id: 'phone' }, 12);
    expect(chosen.choose(selection.changes(), [list, ...parts, again])).toEqual([
      inPhone,
      inAttic,
      again,
    ]);
    expect(chosen.changes()).toBeNull();
  });

  test('one both chosen and typed goes from both, and stays in both', () => {
    const chosen = new ChosenTags();
    chosen.reset(['phone'], []);
    const kept = chosen.selection(parts);
    kept.toggle('errands');
    expect(chosen.choose(kept.changes(), parts)).toEqual([]);
    expect(chosen.changes()?.add).toEqual(['phone', 'errands']);
    const selection = chosen.selection(parts);
    selection.toggle('phone');
    expect(chosen.choose(selection.changes(), parts)).toEqual([inPhone]);
    expect(chosen.changes()?.add).toEqual(['errands']);
  });

  test('closing the picker without a change is not choosing others', () => {
    const chosen = new ChosenTags();
    chosen.reset([], ['errands']);
    const taken = chosen.take();
    chosen.choose(chosen.selection(parts).changes(), parts);
    chosen.restore(taken);
    expect(chosen.changes()).toEqual({ add: ['errands'], remove: [], create: [] });
  });
});

describe('chosenTagChips', () => {
  const typed = (name: { id: Id } | { create: string }, start = 0): TitlePart => ({
    start,
    end: start + 1,
    kind: 'tag',
    name,
  });
  const shown = (chips: ReturnType<typeof chosenTagChips>) =>
    chips.map(({ title, tagId, typed: part }) => [title, tagId, part?.start ?? null]);

  test('those picked and typed in the user’s order, then the new ones, each saying where it is typed', () => {
    const chosen = { add: ['house', 'errands'], remove: [], create: ['garden'] };
    const parts = [typed({ id: 'phone' }, 4), typed({ create: 'attic' }, 9)];
    expect(shown(chosenTagChips(tags, chosen, parts))).toEqual([
      ['Errands', 'errands', null],
      ['Phone', 'phone', 4],
      ['House errands', 'house', null],
      ['garden', null, null],
      ['attic', null, 9],
    ]);
  });

  test('one both picked and typed is one chip, as typed', () => {
    const chosen = { add: ['phone'], remove: [], create: ['garden'] };
    const parts = [typed({ id: 'phone' }, 4), typed({ create: 'Garden' }, 9)];
    expect(shown(chosenTagChips(tags, chosen, parts))).toEqual([
      ['Phone', 'phone', 4],
      ['garden', null, 9],
    ]);
  });

  test('a tag that is gone has none, and no tags no chips', () => {
    expect(chosenTagChips([errands], { add: ['phone'], remove: [], create: [] }, [])).toEqual([]);
    expect(chosenTagChips(tags, null, [])).toEqual([]);
  });

  test('a new tag looks as it will: the default icon, and no color of its own', () => {
    const [chip] = chosenTagChips(tags, null, [typed({ create: 'attic' })]);
    expect(chip).toMatchObject({ key: 'new:attic', icon: tagIcon(''), color: undefined });
  });
});

describe('withTypedTags', () => {
  const typed = (name: { id: Id } | { create: string }): TitlePart => ({
    start: 0,
    end: 1,
    kind: 'tag',
    name,
  });
  const chosen = { add: ['phone'], remove: [], create: ['garden'] };

  test('adds the tags typed in the title to those chosen, each once', () => {
    const parts = [
      typed({ id: 'errands' }),
      typed({ id: 'phone' }),
      typed({ create: 'attic' }),
      typed({ create: 'Garden' }),
    ];
    expect(withTypedTags(chosen, parts)).toEqual({
      add: ['phone', 'errands'],
      remove: [],
      create: ['garden', 'attic'],
    });
    // Those chosen are kept as chosen.
    expect(chosen).toEqual({ add: ['phone'], remove: [], create: ['garden'] });
  });

  test('without typed tags it is what was chosen, and null for no tags at all', () => {
    const list: TitlePart = { start: 0, end: 1, kind: 'list', name: { id: 'home' } };
    expect(withTypedTags(chosen, [list])).toEqual(chosen);
    expect(withTypedTags(null, [list])).toBeNull();
    expect(withTypedTags(null, [typed({ id: 'phone' })])).toEqual({
      add: ['phone'],
      remove: [],
      create: [],
    });
  });
});
