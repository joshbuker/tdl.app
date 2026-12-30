import { describe, expect, test, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  defaultPresetView,
  presetView,
  type BasePreset,
  type FilterGroup,
  type PresetId,
  type PresetView,
  type Settings,
  type Sort,
  type TagFilter,
} from '@tdl/domain';
import { addCondition, draftOf, removeItem } from './filter-builder.ts';
import {
  addSort,
  advancedFilterUpdate,
  builderUpdate,
  changeSettings,
  clearFilter,
  FILTER_FULL_KEY,
  moveSort,
  queueSettings,
  removeSort,
  resetNavigationChanges,
  resetPreset,
  resetPresetChanges,
  saveSettings,
  showHiddenChanges,
  tagModeUpdate,
  tagToggleUpdate,
  followAccount,
  toggleListFilter,
  toggleTagFilter,
  toggleUntagged,
  turnSort,
  viewUpdate,
  type SettingUpdate,
} from './setting-changes.ts';

const ok = { ok: true as const, value: undefined };

const two = [
  { field: 'preset.inbox.showCompleted', value: true },
  { field: 'preset.inbox.showLater', value: true },
];

describe('changeSettings', () => {
  test('writes every change in order, with no error', async () => {
    const changeSetting = vi.fn().mockResolvedValue(ok);
    expect(await changeSettings({ changeSetting }, two)).toBeNull();
    expect(changeSetting.mock.calls).toEqual([
      ['preset.inbox.showCompleted', true],
      ['preset.inbox.showLater', true],
    ]);
  });

  test('stops at a refused change, giving its error', async () => {
    const changeSetting = vi
      .fn()
      .mockResolvedValue(ok)
      .mockResolvedValueOnce({ ok: false, errors: [{ field: 'x', code: 'invalid' }] });
    expect(await changeSettings({ changeSetting }, two)).toBe('errors.invalid');
    expect(changeSetting).toHaveBeenCalledTimes(1);
  });

  test('a write that throws is an unknown error, not an unhandled rejection', async () => {
    const changeSetting = vi.fn().mockRejectedValue(new Error('not-ready'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await changeSettings({ changeSetting }, two)).toBe('errors.unknown');
    expect(changeSetting).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

/** Shows a change only once it's stored, a moment after it was asked for. */
function slowController(
  refuse: (value: unknown) => boolean = () => false,
  property: keyof PresetView = 'filterLists',
) {
  let settings: Settings = DEFAULT_SETTINGS;
  return {
    settings: () => settings,
    changeSetting: vi.fn(async (_field: string, value: unknown) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (refuse(value)) {
        return { ok: false as const, errors: [{ field: 'x', code: 'invalid' as const }] };
      }
      const view = { ...presetView(settings, 'all'), [property]: value };
      settings = { ...settings, presets: { all: view } };
      return ok;
    }),
  };
}

describe('queueSettings', () => {
  const tick = (id: string) =>
    viewUpdate('all', 'filterLists', (view) => toggleListFilter(view.filterLists, id));

  test('three lists ticked at once are all kept', async () => {
    const c = slowController();
    const results = await Promise.all(['a', 'b', 'c'].map((id) => queueSettings(c, tick(id))));
    expect(results).toEqual([null, null, null]);
    expect(presetView(c.settings(), 'all').filterLists).toEqual(['a', 'b', 'c']);
    expect(c.changeSetting.mock.calls[0]?.[0]).toBe('preset.all.filterLists');
  });

  test("one that is refused or throws gives its own error, and doesn't stop the next", async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const c = slowController((value) => (value as string[]).includes('b'));
    const broken = queueSettings(c, () => {
      throw new Error('not-ready');
    });
    const results = ['a', 'b', 'c'].map((id) => queueSettings(c, tick(id)));
    expect(await Promise.all([broken, ...results])).toEqual([
      'errors.unknown',
      null,
      'errors.invalid',
      null,
    ]);
    expect(presetView(c.settings(), 'all').filterLists).toEqual(['a', 'c']);
    logged.mockRestore();
  });
});

describe('a filter that would hold too many', () => {
  const refuse = () => slowController(() => true);
  const ids = (count: number) => Array.from({ length: count }, (_, index) => String(index));
  const store = (property: 'filterLists' | 'filterTags', value: PresetView[typeof property]) =>
    queueSettings(
      refuse(),
      viewUpdate('all', property, () => value),
    );

  test('says that it is full, for lists and for tags', async () => {
    expect(await store('filterLists', ids(101))).toBe(FILTER_FULL_KEY);
    expect(await store('filterTags', { mode: 'any', tagIds: ids(101) })).toBe(FILTER_FULL_KEY);
  });

  test('one refused for another reason gives the usual error', async () => {
    expect(await store('filterLists', ids(100))).toBe('errors.invalid');
    const order = [{ field: 'listOrder', value: ids(101) }];
    expect(await queueSettings(refuse(), () => order)).toBe('errors.invalid');
  });
});

describe('a tag and Any, All or None tapped at once', () => {
  /** Queues the updates together, and gives the filter stored after them and how many writes it took. */
  async function stored(filterTags: TagFilter | null, ...updates: SettingUpdate[]) {
    const c = slowController(undefined, 'filterTags');
    await queueSettings(
      c,
      viewUpdate('all', 'filterTags', () => filterTags),
    );
    c.changeSetting.mockClear();
    const results = await Promise.all(updates.map((update) => queueSettings(c, update)));
    expect(results).toEqual(updates.map(() => null));
    const writes = c.changeSetting.mock.calls.length;
    return { filter: presetView(c.settings(), 'all').filterTags, writes };
  }

  test('the mode, then a tag: the mode stored by then is kept, not the one at the tap', async () => {
    const { filter } = await stored(
      { mode: 'any', tagIds: ['errands'] },
      tagModeUpdate('all', 'all'),
      tagToggleUpdate('all', ['phone'], 'any'),
    );
    expect(filter).toEqual({ mode: 'all', tagIds: ['errands', 'phone'] });
  });

  test('a tag, then the mode, with no tags stored before', async () => {
    for (const before of [null, { mode: 'untagged' }] as const) {
      const { filter } = await stored(
        before,
        tagToggleUpdate('all', ['errands'], 'any'),
        tagModeUpdate('all', 'none'),
      );
      expect(filter).toEqual({ mode: 'none', tagIds: ['errands'] });
    }
  });

  test('the mode, then the first tag, which starts with it', async () => {
    const { filter, writes } = await stored(
      null,
      tagModeUpdate('all', 'none'),
      tagToggleUpdate('all', ['errands'], 'none'),
    );
    expect(filter).toEqual({ mode: 'none', tagIds: ['errands'] });
    // With no tags there is nothing to store the mode in, so it isn't written.
    expect(writes).toBe(1);
  });
});

describe("a tap in a filter's menu", () => {
  test('ticks and unticks a list, keeping those that are gone', () => {
    expect(toggleListFilter(['gone', 'home'], 'work')).toEqual(['gone', 'home', 'work']);
    expect(toggleListFilter(['gone', 'home'], 'home')).toEqual(['gone']);
  });

  test('ticks and unticks a tag, with every tag of its title, keeping those that are gone', () => {
    const stored: TagFilter = { mode: 'all', tagIds: ['gone', 'a'] };
    expect(toggleTagFilter(stored, ['b', 'c'])).toEqual({
      mode: 'all',
      tagIds: ['gone', 'a', 'b', 'c'],
    });
    // Only one of the two was stored: the row shows ticked, so a tap unticks it.
    expect(toggleTagFilter(stored, ['a', 'b'])).toEqual({ mode: 'all', tagIds: ['gone'] });
  });

  test('the first tag ticked starts with Any, also after "No tags"; unticking the last is off', () => {
    expect(toggleTagFilter(null, ['a'])).toEqual({ mode: 'any', tagIds: ['a'] });
    expect(toggleTagFilter({ mode: 'untagged' }, ['a'])).toEqual({ mode: 'any', tagIds: ['a'] });
    expect(toggleTagFilter({ mode: 'none', tagIds: ['a'] }, ['a'])).toBeNull();
  });

  test('"No tags" replaces the tags ticked, and a second tap turns it off', () => {
    expect(toggleUntagged({ mode: 'all', tagIds: ['a'] })).toEqual({ mode: 'untagged' });
    expect(toggleUntagged(null)).toEqual({ mode: 'untagged' });
    expect(toggleUntagged({ mode: 'untagged' })).toBeNull();
  });

  test("a chip's ✕ turns its filter off", () => {
    const changes = (kind: Parameters<typeof clearFilter>[1]) =>
      clearFilter('all', kind)(DEFAULT_SETTINGS);
    expect(changes('list')).toEqual([{ field: 'preset.all.filterLists', value: [] }]);
    expect(changes('tags')).toEqual([{ field: 'preset.all.filterTags', value: null }]);
    expect(changes('deadline')).toEqual([{ field: 'preset.all.filterDeadline', value: null }]);
    expect(changes('fits')).toEqual([{ field: 'preset.all.filterFits', value: null }]);
  });
});

const settingsWith = (preset: BasePreset, view: Partial<PresetView>): Settings => ({
  ...DEFAULT_SETTINGS,
  presets: { [preset]: { ...defaultPresetView(preset), ...view } },
});

describe('a tap in the Sort menu', () => {
  const title: Sort = { by: 'title', direction: 'asc' };
  const deadline: Sort = { by: 'deadline', direction: 'desc' };
  const dependency: Sort = { by: 'dependency', direction: 'asc' };

  /** What an update stores with these sorts on, or null if it writes nothing. */
  function stores(update: SettingUpdate, ...sorts: Sort[]): unknown {
    const changes = update(settingsWith('all', { sorts }));
    expect(changes.length).toBeLessThanOrEqual(1);
    if (changes[0] === undefined) return null;
    expect(changes[0].field).toBe('preset.all.sorts');
    return changes[0].value;
  }

  test('adds one at the end, in the direction it starts with', () => {
    expect(stores(addSort('all', 'title'))).toEqual([title]);
    expect(stores(addSort('all', 'blocksTotal'), title)).toEqual([
      title,
      { by: 'blocksTotal', direction: 'desc' },
    ]);
    expect(stores(addSort('all', 'deadline'), deadline)).toBeNull();
  });

  test('removes one', () => {
    expect(stores(removeSort('all', 'title'), title, deadline)).toEqual([deadline]);
    expect(stores(removeSort('all', 'schedule'), title, deadline)).toBeNull();
  });

  test('moves one up or down, but not past an end', () => {
    expect(stores(moveSort('all', 'deadline', -1), title, deadline)).toEqual([deadline, title]);
    expect(stores(moveSort('all', 'title', 1), title, deadline, dependency)).toEqual([
      deadline,
      title,
      dependency,
    ]);
    expect(stores(moveSort('all', 'title', -1), title, deadline)).toBeNull();
    expect(stores(moveSort('all', 'deadline', 1), title, deadline)).toBeNull();
    expect(stores(moveSort('all', 'schedule', 1), title, deadline)).toBeNull();
  });

  test('turns one round, except dependency order', () => {
    expect(stores(turnSort('all', 'title'), title, deadline)).toEqual([
      { by: 'title', direction: 'desc' },
      deadline,
    ]);
    expect(stores(turnSort('all', 'deadline'), deadline)).toEqual([
      { by: 'deadline', direction: 'asc' },
    ]);
    expect(stores(turnSort('all', 'dependency'), dependency)).toBeNull();
    expect(stores(turnSort('all', 'schedule'), title)).toBeNull();
  });

  test('two added at once are both kept, and so is moving one twice', async () => {
    const c = slowController(undefined, 'sorts');
    const by = () => presetView(c.settings(), 'all').sorts.map((sort) => sort.by);
    const queue = (...updates: SettingUpdate[]) =>
      Promise.all(updates.map((update) => queueSettings(c, update)));
    await queue(addSort('all', 'title'), addSort('all', 'deadline'), addSort('all', 'schedule'));
    expect(by()).toEqual(['title', 'deadline', 'schedule']);
    await queue(moveSort('all', 'schedule', -1), moveSort('all', 'schedule', -1));
    expect(by()).toEqual(['schedule', 'title', 'deadline']);
  });
});

describe('the advanced filter', () => {
  const flagged: FilterGroup = { match: 'all', items: [{ field: 'highPriority', op: 'yes' }] };
  const overdue: FilterGroup = {
    match: 'all',
    items: [{ field: 'effectiveDeadline', op: 'due', within: 'overdue' }],
  };
  const quick: Partial<PresetView> = {
    filterLists: ['gone'],
    filterDeadline: 'overdue',
    filterMatch: 'any',
    showBlocked: false,
  };

  describe('advancedFilterUpdate', () => {
    const changes = (view: Partial<PresetView>, filter: FilterGroup | null) =>
      advancedFilterUpdate('all', filter)(settingsWith('all', view));

    test('stores the filter first, then turns off the quick filters that are on', () => {
      expect(changes(quick, flagged)).toEqual([
        { field: 'preset.all.filterAdvanced', value: flagged },
        { field: 'preset.all.filterLists', value: [] },
        { field: 'preset.all.filterDeadline', value: null },
        { field: 'preset.all.filterMatch', value: 'all' },
        { field: 'preset.all.showBlocked', value: true },
      ]);
      expect(changes({}, flagged)).toEqual([
        { field: 'preset.all.filterAdvanced', value: flagged },
      ]);
    });

    test('writes nothing when nothing differs', () => {
      expect(changes({}, null)).toEqual([]);
      expect(changes({ filterAdvanced: flagged }, structuredClone(flagged))).toEqual([]);
    });

    test('taking it off leaves every quick filter off, Next up on Today too', () => {
      expect(changes({ filterAdvanced: flagged }, null)).toEqual([
        { field: 'preset.all.filterAdvanced', value: null },
      ]);
      const today = settingsWith('today', { filterAdvanced: flagged });
      expect(advancedFilterUpdate('today', null)(today)).toEqual([
        { field: 'preset.today.filterAdvanced', value: null },
        { field: 'preset.today.showBlocked', value: true },
      ]);
    });
  });

  describe('builderUpdate', () => {
    const records = { lists: new Map(), tags: new Map() };
    const changes = (view: Partial<PresetView>, draft: ReturnType<typeof draftOf>) =>
      builderUpdate('all', draft, records)(settingsWith('all', view)).map(({ value }) => value);
    const draft = draftOf(overdue);
    const more = addCondition(draft, draft.key);

    test('quick filters stay as they are until the conditions differ from them', () => {
      expect(changes({ filterDeadline: 'overdue' }, draft)).toEqual([]);
      // One that isn't finished is no difference yet.
      expect(changes({ filterDeadline: 'overdue' }, more)).toEqual([]);
      expect(changes({ filterDeadline: 'today' }, draft)).toEqual([overdue, null]);
    });

    test('nor when nothing finished is left', () => {
      const unfinished = removeItem(more, draft.items[0]!.key);
      expect(changes({ filterDeadline: 'overdue' }, unfinished)).toEqual([]);
      // On already, the filter goes off meanwhile.
      expect(changes({ filterAdvanced: overdue }, unfinished)).toEqual([null]);
    });

    test('with every condition removed, the quick filters they came from go too', () => {
      const none = removeItem(draft, draft.items[0]!.key);
      expect(changes({ filterDeadline: 'overdue' }, none)).toEqual([null]);
      expect(changes({ filterAdvanced: overdue }, none)).toEqual([null]);
      expect(changes({}, none)).toEqual([]);
    });

    test('goes by what is stored when its turn comes', () => {
      // Back to what the quick filters were, once the change before has been stored.
      expect(changes({ filterAdvanced: flagged }, draft)).toEqual([overdue]);
    });
  });
});

describe('resetPresetChanges', () => {
  test('gives nothing for a preset as it is by default', () => {
    expect(resetPresetChanges(DEFAULT_SETTINGS, 'today')).toEqual([]);
    // Stored, and the same as the defaults.
    expect(resetPresetChanges(settingsWith('all', { filterLists: [] }), 'all')).toEqual([]);
  });

  test('puts back only what differs, the page and the filters included', () => {
    const changed = settingsWith('all', {
      page: 'tree',
      showCompleted: true,
      filterLists: ['home'],
      filterTags: { mode: 'untagged' },
      filterMatch: 'any',
    });
    expect(resetPresetChanges(changed, 'all')).toEqual([
      { field: 'preset.all.page', value: 'list' },
      { field: 'preset.all.showCompleted', value: false },
      { field: 'preset.all.filterLists', value: [] },
      { field: 'preset.all.filterTags', value: null },
      { field: 'preset.all.filterMatch', value: 'all' },
    ]);
  });

  test('puts back a stored "scheduled later" where that toggle is not offered', () => {
    expect(resetPresetChanges(settingsWith('today', { showLater: false }), 'today')).toEqual([
      { field: 'preset.today.showLater', value: true },
    ]);
  });

  test("puts Today's Next up back on", () => {
    expect(resetPresetChanges(settingsWith('today', { showBlocked: true }), 'today')).toEqual([
      { field: 'preset.today.showBlocked', value: false },
    ]);
  });

  test("puts Today's sorts back", () => {
    expect(resetPresetChanges(settingsWith('today', { sorts: [] }), 'today')).toEqual([
      { field: 'preset.today.sorts', value: defaultPresetView('today').sorts },
    ]);
  });

  test('takes the advanced filter off', () => {
    const filterAdvanced: PresetView['filterAdvanced'] = {
      match: 'any',
      items: [{ field: 'nextUp', op: 'yes' }],
    };
    expect(
      resetPresetChanges(settingsWith('today', { showBlocked: true, filterAdvanced }), 'today'),
    ).toEqual([
      { field: 'preset.today.showBlocked', value: false },
      { field: 'preset.today.filterAdvanced', value: null },
    ]);
  });

  test('clears lists and tags that are gone, and a filter the preset does not offer', () => {
    // It knows nothing of the records, so these are cleared as any other.
    const stored = settingsWith('inbox', {
      filterLists: ['gone'],
      filterTags: { mode: 'all', tagIds: ['gone'] },
    });
    expect(resetPresetChanges(stored, 'inbox')).toEqual([
      { field: 'preset.inbox.filterLists', value: [] },
      { field: 'preset.inbox.filterTags', value: null },
    ]);
  });
});

describe('Reset of a saved preset', () => {
  const saved: PresetId = 'saved-mine';
  const own: PresetView = {
    ...defaultPresetView('all'),
    page: 'tree',
    filterLists: ['home', 'work'],
    sorts: [{ by: 'title', direction: 'asc' }],
  };
  const settings = (changes: Partial<PresetView>): Settings => ({
    ...DEFAULT_SETTINGS,
    saved: new Map([['mine', { id: 'mine', title: 'Mine', base: 'all', view: own }]]),
    presets: { [saved]: { ...own, ...changes } },
  });

  test('goes back to what was saved, not to the defaults of what it was made from', () => {
    expect(resetPresetChanges(settings({}), saved)).toEqual([]);
    expect(resetPresetChanges(settings({ sorts: [], filterLists: ['home'] }), saved)).toEqual([
      { field: 'preset.saved-mine.filterLists', value: ['home', 'work'] },
      { field: 'preset.saved-mine.sorts', value: own.sorts },
    ]);
  });

  test('writes nothing for the same lists in another order', () => {
    expect(resetPresetChanges(settings({ filterLists: ['work', 'home'] }), saved)).toEqual([]);
  });

  test('gives the page that was saved to go to, as saved when its turn comes', async () => {
    let current = settings({ page: 'list' });
    const c = { settings: () => current, changeSetting: vi.fn().mockResolvedValue(ok) };
    const reset = resetPreset(c, saved);
    current = {
      ...current,
      saved: new Map([
        ['mine', { id: 'mine', title: 'Mine', base: 'all', view: { ...own, page: 'graph' } }],
      ]),
    };
    expect(await reset).toEqual({ error: null, path: '/presets/saved-mine/graph' });
    expect(c.changeSetting.mock.calls).toEqual([['preset.saved-mine.page', 'graph']]);
  });
});

describe('showHiddenChanges', () => {
  test('turns every toggle on and every filter off, and combines them with All again', () => {
    const hiding = settingsWith('today', {
      page: 'tree',
      showLater: false,
      filterLists: ['gone'],
      filterTags: { mode: 'untagged' },
      filterDeadline: 'today',
      filterFits: 'PT15M',
      filterMatch: 'any',
      sorts: [{ by: 'title', direction: 'asc' }],
    });
    // Not the page or the sorts, which hide nothing.
    expect(showHiddenChanges(hiding, 'today')).toEqual([
      { field: 'preset.today.showCompleted', value: true },
      { field: 'preset.today.showBlocked', value: true },
      { field: 'preset.today.showLater', value: true },
      { field: 'preset.today.filterLists', value: [] },
      { field: 'preset.today.filterTags', value: null },
      { field: 'preset.today.filterDeadline', value: null },
      { field: 'preset.today.filterFits', value: null },
      { field: 'preset.today.filterMatch', value: 'all' },
    ]);
  });
});

describe('showHiddenChanges, for an advanced filter', () => {
  test('takes it off, and quick filters stored beside it, which would hide tasks again', () => {
    const hiding = settingsWith('all', {
      showCompleted: true,
      filterDeadline: 'today',
      filterAdvanced: { match: 'all', items: [] },
    });
    expect(showHiddenChanges(hiding, 'all')).toEqual([
      { field: 'preset.all.filterDeadline', value: null },
      { field: 'preset.all.filterAdvanced', value: null },
    ]);
  });
});

describe('showHiddenChanges, for what is already so', () => {
  test('writes nothing: it could overrule a filter set on another device meanwhile', () => {
    expect(showHiddenChanges(DEFAULT_SETTINGS, 'all')).toEqual([
      { field: 'preset.all.showCompleted', value: true },
    ]);
  });
});

describe('resetPreset', () => {
  const page = (value: PresetView['page']) => viewUpdate('all', 'page', () => value);

  test('gives the default page to go to, also when a page switch was still being stored', async () => {
    const c = slowController(undefined, 'page');
    const switched = queueSettings(c, page('tree'));
    const reset = resetPreset(c, 'all');
    expect(await switched).toBeNull();
    expect(await reset).toEqual({ error: null, path: '/presets/all/list' });
    expect(presetView(c.settings(), 'all').page).toBe('list');
  });

  test('gives no page when the preset remembers the default one', async () => {
    const c = slowController(undefined, 'filterDeadline');
    await queueSettings(
      c,
      viewUpdate('all', 'filterDeadline', () => 'today'),
    );
    expect(await resetPreset(c, 'all')).toEqual({ error: null, path: null });
    expect(presetView(c.settings(), 'all').filterDeadline).toBeNull();
  });

  test('gives why it could not be stored, and no page', async () => {
    const c = slowController((value) => value === 'list', 'page');
    await queueSettings(c, page('tree'));
    expect(await resetPreset(c, 'all')).toEqual({ error: 'errors.invalid', path: null });
  });
});

describe('saveSettings', () => {
  function controller() {
    return {
      setAccountSetting: vi.fn().mockResolvedValue(ok),
      setDeviceOverride: vi.fn().mockResolvedValue(ok),
    };
  }

  test("in Account mode, changes the account's values", async () => {
    const c = controller();
    expect(await saveSettings(c, 'account', [{ field: 'sounds', value: false }])).toBeNull();
    expect(c.setAccountSetting).toHaveBeenCalledWith('sounds', false);
    expect(c.setDeviceOverride).not.toHaveBeenCalled();
  });

  test("in This device mode, changes this device's own values", async () => {
    const c = controller();
    expect(await saveSettings(c, 'device', [{ field: 'sounds', value: false }])).toBeNull();
    expect(c.setDeviceOverride).toHaveBeenCalledWith('sounds', false);
    expect(c.setAccountSetting).not.toHaveBeenCalled();
  });

  test('stops at a refused change, giving its error', async () => {
    const c = controller();
    c.setAccountSetting.mockResolvedValueOnce({
      ok: false,
      errors: [{ field: 'pagesShown', code: 'invalid' }],
    });
    expect(await saveSettings(c, 'account', resetNavigationChanges())).toBe('errors.invalid');
    expect(c.setAccountSetting).toHaveBeenCalledTimes(1);
  });
});

describe('Reset navigation in each mode', () => {
  const controller = () => ({
    setAccountSetting: vi.fn().mockResolvedValue(ok),
    setDeviceOverride: vi.fn().mockResolvedValue(ok),
    clearDeviceOverride: vi.fn().mockResolvedValue(undefined),
  });
  const defaults = [
    ['pagesShown', DEFAULT_SETTINGS.pagesShown],
    ['start', DEFAULT_SETTINGS.start],
    ['tabs', DEFAULT_SETTINGS.tabs],
  ];

  test("This device mode writes the defaults as this device's own values", async () => {
    const c = controller();
    expect(await saveSettings(c, 'device', resetNavigationChanges())).toBeNull();
    expect(c.setDeviceOverride.mock.calls).toEqual(defaults);
    expect(c.setAccountSetting).not.toHaveBeenCalled();
    expect(c.clearDeviceOverride).not.toHaveBeenCalled();
  });

  test("Account mode resets the account, leaving this device's own values in place", async () => {
    const c = controller();
    expect(await saveSettings(c, 'account', resetNavigationChanges())).toBeNull();
    expect(c.setAccountSetting.mock.calls).toEqual(defaults);
    expect(c.setDeviceOverride).not.toHaveBeenCalled();
    expect(c.clearDeviceOverride).not.toHaveBeenCalled();
  });
});

describe('followAccount', () => {
  test("drops this device's own value", async () => {
    const clearDeviceOverride = vi.fn().mockResolvedValue(undefined);
    expect(await followAccount({ clearDeviceOverride }, 'start')).toBeNull();
    expect(clearDeviceOverride).toHaveBeenCalledWith('start');
  });

  test('a failure is an unknown error', async () => {
    const clearDeviceOverride = vi.fn().mockRejectedValue(new Error('not-ready'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await followAccount({ clearDeviceOverride }, 'start')).toBe('errors.unknown');
    logged.mockRestore();
  });
});

describe('resetNavigationChanges', () => {
  test('pages shown, what the app opens on and the tabs go back to their defaults', () => {
    expect(resetNavigationChanges()).toEqual([
      { field: 'pagesShown', value: DEFAULT_SETTINGS.pagesShown },
      { field: 'start', value: DEFAULT_SETTINGS.start },
      { field: 'tabs', value: DEFAULT_SETTINGS.tabs },
    ]);
  });
});
