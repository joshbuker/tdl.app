import { describe, expect, test, vi } from 'vitest';
import { changeSettings, resetToggleChanges } from './setting-changes.ts';

const ok = { ok: true as const, value: undefined };

describe('changeSettings', () => {
  test('writes every change in order, with no error', async () => {
    const changeSetting = vi.fn().mockResolvedValue(ok);
    expect(await changeSettings({ changeSetting }, resetToggleChanges('inbox'))).toBeNull();
    expect(changeSetting.mock.calls).toEqual([
      ['preset.inbox.showCompleted', true],
      ['preset.inbox.showBlocked', true],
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
