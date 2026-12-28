import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createPendingSave } from './pending-save.ts';

describe('createPendingSave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('saves the last value once typing pauses', () => {
    const save = vi.fn(() => Promise.resolve());
    const pending = createPendingSave(save, 1000);
    pending.schedule('a');
    vi.advanceTimersByTime(600);
    pending.schedule('ab');
    vi.advanceTimersByTime(999);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledExactlyOnceWith('ab');
  });

  test('flush saves a pending value at once, and only once', async () => {
    const save = vi.fn(() => Promise.resolve());
    const pending = createPendingSave(save, 1000);
    pending.schedule('ab');
    await pending.flush();
    expect(save).toHaveBeenCalledExactlyOnceWith('ab');
    vi.advanceTimersByTime(1000);
    await pending.flush();
    expect(save).toHaveBeenCalledOnce();
  });

  test('flush with nothing pending saves nothing', async () => {
    const save = vi.fn(() => Promise.resolve());
    await createPendingSave(save, 1000).flush();
    expect(save).not.toHaveBeenCalled();
  });

  test('a save that fails is logged, not left unhandled', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('store-failed');
    const pending = createPendingSave(() => Promise.reject(failure), 1000);
    pending.schedule('a');
    await vi.advanceTimersByTimeAsync(1000);
    expect(error).toHaveBeenCalledExactlyOnceWith(failure);
    error.mockRestore();
  });

  test('a value that failed to save is tried again by the next flush, and saved once', async () => {
    const saved: string[] = [];
    const save = vi.fn((value: string) => {
      saved.push(value);
      return Promise.resolve();
    });
    save.mockRejectedValueOnce(new Error('store-full'));
    const pending = createPendingSave(save, 1000);
    pending.schedule('ab');
    await expect(pending.flush()).rejects.toThrow('store-full');
    await pending.flush();
    await pending.flush();
    expect(saved).toEqual(['ab']);
  });

  test('newer typing replaces a value that failed to save', async () => {
    const saved: string[] = [];
    let fail = (): void => undefined;
    const save = vi.fn((value: string) => {
      saved.push(value);
      return Promise.resolve();
    });
    save.mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          fail = () => {
            reject(new Error('store-full'));
          };
        }),
    );
    const pending = createPendingSave(save, 1000);
    pending.schedule('ab');
    const first = pending.flush();
    pending.schedule('abc');
    fail();
    await expect(first).rejects.toThrow('store-full');
    await pending.flush();
    expect(saved).toEqual(['abc']);
  });

  describe('busy', () => {
    test('is true while a value waits to be saved, and while it is being saved', async () => {
      let finish = (): void => undefined;
      const save = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const pending = createPendingSave(save, 1000);
      expect(pending.busy()).toBe(false);

      pending.schedule('abc');
      expect(pending.busy()).toBe(true);
      const saving = pending.flush();
      expect(pending.busy()).toBe(true);

      finish();
      await saving;
      expect(pending.busy()).toBe(false);
    });

    test('stays true while the user types on during a save', async () => {
      let finish = (): void => undefined;
      const save = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const pending = createPendingSave(save, 1000);
      pending.schedule('abc');
      const saving = pending.flush();
      pending.schedule('abcd');

      finish();
      await saving;
      expect(pending.busy()).toBe(true);
    });

    test('only counts values that match, e.g. the task now shown', () => {
      const pending = createPendingSave<{ taskId: string; value: string }>(
        () => Promise.resolve(),
        1000,
      );
      pending.schedule({ taskId: 'paint', value: 'Buy paint' });
      expect(pending.busy((v) => v.taskId === 'paint')).toBe(true);
      expect(pending.busy((v) => v.taskId === 'fence')).toBe(false);
    });

    test('stays true after a save fails: the value is still unsaved', async () => {
      const pending = createPendingSave(() => Promise.reject(new Error('boom')), 1000);
      pending.schedule('abc');
      await expect(pending.flush()).rejects.toThrow('boom');
      expect(pending.busy()).toBe(true);
    });
  });
});
