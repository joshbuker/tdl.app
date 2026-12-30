import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import {
  DEFAULT_PRESET_VIEW,
  defaultPresetView,
  isChanged,
  newId,
  presetView,
  resolveSettings,
  savedField,
  savedPresetId,
  type Id,
  type PresetView,
} from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, type EditOptions, type Transport } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { defaultFilterOf } from './filter-builder.ts';
import {
  createSaved,
  deleteSaved,
  newSavedView,
  renameSaved,
  saveAsNew,
  saveChanges,
} from './saved-presets.ts';
import { queueSettings, viewUpdate } from './setting-changes.ts';

const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};
const neverExpire: Timers = { set: () => 0, clear: () => undefined };
const NOTICE = { key: 'undo.savedCreated' };

/** The app's settings on a device, with the account's in a real replica, and Undo. */
async function setUp() {
  const store = new MemoryStore();
  const replica = await Replica.open({
    store,
    transport: offline,
    userId: newId(),
    deviceId: 'phone',
  });
  const own = new Map<string, unknown>();
  const controller = {
    settings: () => resolveSettings(replica.state().settings, own),
    deviceOverride: (field: string) => own.get(field),
    setAccountSetting: (field: string, value: unknown, options?: EditOptions) =>
      replica.setSetting(field, value, options),
    changeSetting: (field: string, value: unknown) => replica.setSetting(field, value),
  };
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
  const stored = () => Object.fromEntries(replica.state().settings);
  const titles = () => [...controller.settings().saved.values()].map((saved) => saved.title);
  /** Makes one from All tasks, with its Undo over. */
  const make = async (title: string, view: Partial<PresetView> = {}): Promise<Id> => {
    const made = await createSaved(
      controller,
      { title, base: 'all', view: { ...DEFAULT_PRESET_VIEW, ...view } },
      {},
    );
    if (!made.ok) throw new Error('not made');
    return made.value;
  };
  return { store, replica, controller, undo, own, stored, titles, make };
}

const byTitle: PresetView['sorts'] = [{ by: 'title', direction: 'asc' }];

describe('createSaved', () => {
  test('stores its base and view, puts it last, and gives its title after everything else', async () => {
    const { replica, controller, make } = await setUp();
    const first = await make('Errands');
    const before = replica.pending().length;
    const second = await make('  Calls ', { sorts: byTitle });
    const { saved, savedOrder } = controller.settings();
    expect(saved.get(second)).toEqual({
      id: second,
      title: 'Calls',
      base: 'all',
      view: { ...DEFAULT_PRESET_VIEW, sorts: byTitle },
    });
    expect(savedOrder).toEqual([first, second]);
    const fields = replica
      .pending()
      .slice(before)
      .map((op) => op.content?.field);
    expect(fields.at(-1)).toBe(savedField(second, 'title'));
  });

  test('keeps those not in the order yet before the new one', async () => {
    const { replica, controller, make } = await setUp();
    const [zebra, ant] = [await make('Zebra'), await make('Ant')];
    // As after two devices each made one offline: only one device's order was kept.
    await replica.setSetting('savedOrder', [zebra]);
    const last = await make('Moose');
    expect(controller.settings().savedOrder).toEqual([zebra, ant, last]);
  });

  test('refuses a name lists refuse, saying why, and stores nothing', async () => {
    const { controller, stored } = await setUp();
    const create = (title: string) =>
      createSaved(controller, { title, base: 'all', view: DEFAULT_PRESET_VIEW }, {});
    expect(await create('  ')).toEqual({
      ok: false,
      errors: [{ field: 'title', code: 'required' }],
    });
    expect(await create('x'.repeat(501))).toEqual({
      ok: false,
      errors: [{ field: 'title', code: 'too-long' }],
    });
    expect(stored()).toEqual({});
  });
});

describe('newSavedView', () => {
  const NO_RECORDS = { lists: new Map(), tags: new Map() };
  const filter = {
    match: 'all' as const,
    items: [{ field: 'title' as const, op: 'contains' as const, text: 'call' }],
  };

  test("has the filter built, in place of the base's own quick filters", () => {
    expect(newSavedView('today', filter, NO_RECORDS)).toEqual({
      ...defaultPresetView('today'),
      showBlocked: true,
      filterAdvanced: filter,
    });
  });

  test("left as the builder starts, keeps the base's own quick filters", () => {
    const start = defaultFilterOf('today', NO_RECORDS);
    expect(start?.items).toHaveLength(1);
    expect(newSavedView('today', start, NO_RECORDS)).toEqual(defaultPresetView('today'));
  });

  test("with the base's own conditions removed, shows what they left out", () => {
    expect(newSavedView('today', null, NO_RECORDS)).toEqual({
      ...defaultPresetView('today'),
      showBlocked: true,
    });
  });

  test('with no filter, is as the preset it is made from starts', () => {
    expect(newSavedView('all', null, NO_RECORDS)).toEqual(defaultPresetView('all'));
  });
});

describe('saveAsNew', () => {
  test("keeps the preset's view, and puts that preset back, all taken back by one Undo", async () => {
    const { controller, undo, stored, titles } = await setUp();
    await queueSettings(
      controller,
      viewUpdate('today', 'sorts', () => byTitle),
    );
    const before = stored();
    const made = await undo.edit(NOTICE, (options) =>
      saveAsNew(controller, 'today', 'Mine', options),
    );
    if (!made.ok) throw new Error('not made');
    const settings = controller.settings();
    expect(settings.saved.get(made.value)).toMatchObject({
      title: 'Mine',
      base: 'today',
      view: { ...defaultPresetView('today'), sorts: byTitle },
    });
    expect(presetView(settings, 'today')).toEqual(defaultPresetView('today'));

    expect(undo.held()?.notice).toEqual(NOTICE);
    await undo.undo();
    expect(stored()).toEqual(before);
    expect(titles()).toEqual([]);
  });

  test('has a change made just before it', async () => {
    const { controller, undo } = await setUp();
    const change = queueSettings(
      controller,
      viewUpdate('all', 'sorts', () => byTitle),
    );
    const made = await undo.edit(NOTICE, (options) =>
      saveAsNew(controller, 'all', 'Mine', options),
    );
    await change;
    if (!made.ok) throw new Error('not made');
    expect(controller.settings().saved.get(made.value)?.view.sorts).toEqual(byTitle);
    expect(presetView(controller.settings(), 'all').sorts).toEqual([]);
    expect(undo.held()?.notice).toEqual(NOTICE);
  });

  test('from a changed saved preset, takes its base, and puts it back to what was saved', async () => {
    const { controller, make } = await setUp();
    const id = await make('Errands', { showCompleted: true });
    const preset = savedPresetId(id);
    await queueSettings(
      controller,
      viewUpdate(preset, 'sorts', () => byTitle),
    );
    const made = await saveAsNew(controller, preset, 'By title', {});
    if (!made.ok) throw new Error('not made');
    const settings = controller.settings();
    expect(settings.saved.get(made.value)).toMatchObject({
      base: 'all',
      view: { showCompleted: true, sorts: byTitle },
    });
    expect(presetView(settings, preset)).toEqual(settings.saved.get(id)?.view);
  });

  test("keeps a device's own value in the new one, and leaves it alone where it is", async () => {
    const { controller, own, stored } = await setUp();
    own.set('preset.all.sorts', byTitle);
    const made = await saveAsNew(controller, 'all', 'Mine', {});
    if (!made.ok) throw new Error('not made');
    expect(controller.settings().saved.get(made.value)?.view.sorts).toEqual(byTitle);
    expect(presetView(controller.settings(), 'all').sorts).toEqual(byTitle);
    expect(stored()).not.toHaveProperty(['preset.all.sorts']);
  });

  test("a saved preset that isn't there is refused", async () => {
    const { controller, stored } = await setUp();
    const gone = await saveAsNew(controller, savedPresetId(newId()), 'Mine', {});
    expect(gone).toEqual({ ok: false, errors: [{ field: 'preset', code: 'not-found' }] });
    expect(stored()).toEqual({});
  });

  test('a write that fails half way takes back what it had written', async () => {
    const { controller, undo, stored } = await setUp();
    await queueSettings(
      controller,
      viewUpdate('all', 'sorts', () => byTitle),
    );
    const before = stored();
    const failing = {
      ...controller,
      setAccountSetting: (field: string, value: unknown, options?: EditOptions) =>
        field.endsWith('.title')
          ? Promise.resolve({
              ok: false as const,
              errors: [{ field, code: 'invalid' as const }],
            })
          : controller.setAccountSetting(field, value, options),
    };
    const saving = undo.edit(NOTICE, (options) => saveAsNew(failing, 'all', 'Mine', options));
    await expect(saving).rejects.toThrow();
    expect(stored()).toEqual(before);
    // And the next one still has its turn.
    expect((await saveAsNew(controller, 'all', 'Mine', {})).ok).toBe(true);
  });
});

describe('saveChanges', () => {
  test('makes the view as it is now what was saved, and Undo makes it changed again', async () => {
    const { controller, undo, make } = await setUp();
    const id = await make('Errands');
    const preset = savedPresetId(id);
    const records = { lists: new Map(), tags: new Map() };
    const changed = () => {
      const settings = controller.settings();
      const saved = settings.saved.get(id);
      if (saved === undefined) throw new Error('gone');
      return isChanged('all', presetView(settings, preset), saved.view, records);
    };
    const change = queueSettings(
      controller,
      viewUpdate(preset, 'sorts', () => byTitle),
    );
    const save = undo.edit(NOTICE, (options) => saveChanges(controller, id, options));
    await change;
    expect(await save).toEqual({ ok: true, value: undefined });
    expect(changed()).toBe(false);
    expect(controller.settings().saved.get(id)?.view.sorts).toEqual(byTitle);
    await undo.undo();
    expect(changed()).toBe(true);
    expect(presetView(controller.settings(), preset).sorts).toEqual(byTitle);
  });

  test('writes nothing when nothing differs, or it is gone', async () => {
    const { replica, controller, undo, make } = await setUp();
    const id = await make('Errands');
    const before = replica.pending().length;
    await undo.edit(NOTICE, (options) => saveChanges(controller, id, options));
    expect(undo.held()).toBeNull();
    expect(await saveChanges(controller, newId(), {})).toEqual({
      ok: false,
      errors: [{ field: 'preset', code: 'not-found' }],
    });
    expect(replica.pending()).toHaveLength(before);
  });
});

describe('renameSaved and deleteSaved', () => {
  test('a rename is trimmed, checked as a list title is, and undone', async () => {
    const { controller, undo, titles, make } = await setUp();
    const id = await make('Errands');
    expect(await renameSaved(controller, id, '', {})).toEqual({
      ok: false,
      errors: [{ field: 'title', code: 'required' }],
    });
    await undo.edit(NOTICE, (options) => renameSaved(controller, id, ' Calls ', options));
    expect(titles()).toEqual(['Calls']);
    await undo.undo();
    expect(titles()).toEqual(['Errands']);
  });

  test('a rename says which change it replaces', async () => {
    const { replica, controller, make } = await setUp();
    const id = await make('Errands');
    const settings = { type: 'settings' as const, id: replica.pending()[0]?.record.id ?? '' };
    const field = savedField(id, 'title');
    const first = replica.writer(settings, field);
    await renameSaved(controller, id, 'Elsewhere', {});
    await renameSaved(controller, id, 'Here', { basedOn: { [field]: first } });
    expect(replica.pending().at(-1)?.content?.replaces).not.toBeNull();
  });

  test('a delete takes it away and Undo puts it back in its place', async () => {
    const { controller, undo, titles, make } = await setUp();
    const first = await make('Errands');
    const second = await make('Calls');
    await undo.edit(NOTICE, (options) => deleteSaved(controller, first, options));
    expect(titles()).toEqual(['Calls']);
    await undo.undo();
    expect(titles()).toEqual(['Errands', 'Calls']);
    expect(controller.settings().savedOrder).toEqual([first, second]);
  });

  test('a rename after a delete never brings it back', async () => {
    const { controller, titles, make } = await setUp();
    const id = await make('Errands');
    await deleteSaved(controller, id, {});
    await renameSaved(controller, id, 'Calls', {});
    expect(titles()).toEqual([]);
  });
});
