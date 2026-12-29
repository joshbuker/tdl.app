import { describe, expect, test, vi } from 'vitest';
import { DEFAULT_SETTINGS, presetView, type Settings, type TagFilter } from '@tdl/domain';
import {
  changeSettings,
  clearFilter,
  queueSettings,
  resetNavigationChanges,
  resetToggleChanges,
  saveSettings,
  followAccount,
  toggleListFilter,
  toggleTagFilter,
  toggleUntagged,
  viewUpdate,
  withTagMode,
} from './setting-changes.ts';

const ok = { ok: true as const, value: undefined };

describe('changeSettings', () => {
  test('writes every change in order, with no error', async () => {
    const changeSetting = vi.fn().mockResolvedValue(ok);
    expect(await changeSettings({ changeSetting }, resetToggleChanges('inbox'))).toBeNull();
    expect(changeSetting.mock.calls).toEqual([
      ['preset.inbox.showCompleted', true],
      ['preset.inbox.showBlocked', true],
      ['preset.inbox.showLater', true],
    ]);
  });

  test('stops at a refused change, giving its error', async () => {
    const changeSetting = vi
      .fn()
      .mockResolvedValue(ok)
      .mockResolvedValueOnce({ ok: false, errors: [{ field: 'x', code: 'invalid' }] });
    expect(await changeSettings({ changeSetting }, resetToggleChanges('all'))).toBe(
      'errors.invalid',
    );
    expect(changeSetting).toHaveBeenCalledTimes(1);
  });

  test('a write that throws is an unknown error, not an unhandled rejection', async () => {
    const changeSetting = vi.fn().mockRejectedValue(new Error('not-ready'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await changeSettings({ changeSetting }, resetToggleChanges('all'))).toBe(
      'errors.unknown',
    );
    expect(changeSetting).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe('queueSettings', () => {
  /** Shows a change only once it's stored, a moment after it was asked for. */
  function slowController(refuse: (value: unknown) => boolean = () => false) {
    let settings: Settings = DEFAULT_SETTINGS;
    return {
      settings: () => settings,
      changeSetting: vi.fn(async (_field: string, value: unknown) => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        if (refuse(value)) {
          return { ok: false as const, errors: [{ field: 'x', code: 'invalid' as const }] };
        }
        const view = { ...presetView(settings, 'all'), filterLists: value as string[] };
        settings = { ...settings, presets: { all: view } };
        return ok;
      }),
    };
  }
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

  test('Any, All or None keeps the tags, and stores nothing without any', () => {
    expect(withTagMode({ mode: 'any', tagIds: ['a'] }, 'none')).toEqual({
      mode: 'none',
      tagIds: ['a'],
    });
    expect(withTagMode({ mode: 'untagged' }, 'none')).toEqual({ mode: 'untagged' });
    expect(withTagMode(null, 'none')).toBeNull();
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
