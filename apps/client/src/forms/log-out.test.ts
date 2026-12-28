import type { AppState, LogOutResult } from '@tdl/app-core';
import { describe, expect, test } from 'vitest';
import { logOut, showSessionEnded } from './log-out.ts';
import { UnsavedEdits } from './unsaved-edits.ts';

const ready = (sessionEnded: boolean) => ({ kind: 'ready', sessionEnded }) as unknown as AppState;

describe('logOut', () => {
  /** A controller that answers `result`, over a replica with `pending` unsynced changes. */
  function setup(result: LogOutResult, pending = 0) {
    const calls: unknown[] = [];
    const replica = { userPending: () => Array.from({ length: pending }) };
    const controller = {
      state: () => ({ kind: 'ready', sessionEnded: true, replica }) as unknown as AppState,
      logOut: (choice?: 'discard') => {
        calls.push(choice ?? 'ask');
        return Promise.resolve(result);
      },
    };
    const edits = new UnsavedEdits();
    return { controller, calls, edits };
  }

  test('logged out, there is no warning to show', async () => {
    const { controller, edits } = setup({ kind: 'done' });
    await expect(logOut(controller, edits)).resolves.toBeNull();
  });

  test('with unsynced changes, the warning says how many and whether the session ended', async () => {
    const { controller, edits } = setup({ kind: 'unsynced', count: 2, sessionEnded: true });
    await expect(logOut(controller, edits)).resolves.toEqual({ count: 2, sessionEnded: true });
  });

  test('what is still being typed is saved before anything is counted', async () => {
    const { controller, calls, edits } = setup({ kind: 'done' });
    edits.add(async () => {
      await Promise.resolve();
      calls.push('saved');
    });
    await logOut(controller, edits);
    expect(calls).toEqual(['saved', 'ask']);
  });

  test("typing that can't be saved keeps the user logged in, and counts in the warning", async () => {
    const { controller, calls, edits } = setup({ kind: 'done' }, 2);
    edits.add(() => Promise.reject(new Error('store-full')));
    await expect(logOut(controller, edits)).resolves.toEqual({ count: 3, sessionEnded: true });
    expect(calls).toEqual([]);
  });

  test('discarding saves nothing first, and passes the choice on', async () => {
    const { controller, calls, edits } = setup({ kind: 'done' });
    edits.add(() => Promise.reject(new Error('store-full')));
    await expect(logOut(controller, edits, 'discard')).resolves.toBeNull();
    expect(calls).toEqual(['discard']);
  });
});

describe('showSessionEnded', () => {
  const warning = { count: 1, sessionEnded: true };

  test('shows while the session has ended', () => {
    expect(showSessionEnded(ready(true), null)).toBe(true);
  });

  test('gives way to the logout warning while it is open', () => {
    expect(showSessionEnded(ready(true), warning)).toBe(false);
  });

  test('stays hidden while the session is live, or logged out', () => {
    expect(showSessionEnded(ready(false), null)).toBe(false);
    expect(showSessionEnded({ kind: 'logged-out' }, null)).toBe(false);
  });
});
