import { describe, expect, test, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@tdl/domain';
import {
  changeSettings,
  resetNavigationChanges,
  resetToggleChanges,
  saveSettings,
  followAccount,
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
