import { describe, expect, test } from 'vitest';
import {
  closeStep,
  dialogEntryOf,
  dialogOf,
  linkedState,
  openedState,
  taskLinkPath,
  taskShownOf,
  taskLinkUrl,
  withDialog,
} from './dialogs.ts';

const TASK = '0193f1c2-7a3b-7c4d-8e5f-0a1b2c3d4e5f';
const OTHER = '0193f1c2-7a3b-7c4d-8e5f-ffffffffffff';

describe('dialogOf', () => {
  test('no dialog in the query', () => {
    expect(dialogOf({})).toEqual({ kind: 'none' });
    expect(dialogOf({ other: 'x' })).toEqual({ kind: 'none' });
  });

  test('a task', () => {
    expect(dialogOf({ task: TASK })).toEqual({ kind: 'task', taskId: TASK });
  });

  test('a search, with or without text', () => {
    expect(dialogOf({ search: 'paint' })).toEqual({ kind: 'search', text: 'paint' });
    expect(dialogOf({ search: '' })).toEqual({ kind: 'search', text: '' });
  });

  test('a search over task detail: the palette opened over a task', () => {
    expect(dialogOf({ task: TASK, search: 'comp' })).toEqual({
      kind: 'search',
      text: 'comp',
      overTaskId: TASK,
    });
    // An invalid task ID: just the search.
    expect(dialogOf({ task: 'nope', search: '' })).toEqual({ kind: 'search', text: '' });
  });

  test('an invalid task ID opens nothing', () => {
    expect(dialogOf({ task: 'not-an-id' })).toEqual({ kind: 'none' });
    expect(dialogOf({ task: TASK.toUpperCase() })).toEqual({ kind: 'none' });
    expect(dialogOf({ task: [TASK] })).toEqual({ kind: 'none' });
    expect(dialogOf({ task: null })).toEqual({ kind: 'none' });
  });
});

describe('withDialog', () => {
  test('round-trips through dialogOf', () => {
    for (const dialog of [
      { kind: 'none' },
      { kind: 'task', taskId: TASK },
      { kind: 'search', text: 'paint fence' },
      { kind: 'search', text: '' },
      { kind: 'search', text: 'x', overTaskId: TASK },
    ] as const) {
      expect(dialogOf(withDialog({}, dialog))).toEqual(dialog);
    }
  });

  test("keeps the page's own query, and replaces any other dialog", () => {
    expect(withDialog({ sort: 'title', search: 'paint' }, { kind: 'task', taskId: TASK })).toEqual({
      sort: 'title',
      task: TASK,
    });
    expect(withDialog({ sort: 'title', task: OTHER }, { kind: 'none' })).toEqual({ sort: 'title' });
  });

  test('drops query values that are not text', () => {
    expect(withDialog({ a: null, b: ['x'], c: 'y' }, { kind: 'none' })).toEqual({ c: 'y' });
  });
});

describe('taskShownOf', () => {
  test('the task detail shows: its own, or the one under a search over it', () => {
    expect(taskShownOf({ kind: 'task', taskId: TASK })).toBe(TASK);
    expect(taskShownOf({ kind: 'search', text: '', overTaskId: TASK })).toBe(TASK);
    expect(taskShownOf({ kind: 'search', text: '' })).toBeNull();
    expect(taskShownOf({ kind: 'none' })).toBeNull();
  });
});

describe('taskLinkPath', () => {
  test('opens the task over the start page', () => {
    expect(taskLinkPath(TASK, '/presets/inbox/list')).toBe(`/presets/inbox/list?task=${TASK}`);
    expect(taskLinkPath(TASK, '/presets/all/list')).toBe(`/presets/all/list?task=${TASK}`);
  });
});

describe('taskLinkUrl', () => {
  test("the task's link on the server's address, not the app's own origin", () => {
    expect(taskLinkUrl('https://tdl.app', TASK, '/presets/inbox/list')).toBe(
      `https://tdl.app/presets/inbox/list?task=${TASK}`,
    );
  });

  test('a trailing slash or a path on the address is kept, without doubling the slash', () => {
    expect(taskLinkUrl('https://example.com/tdl/', TASK, '/presets/all/list')).toBe(
      `https://example.com/tdl/presets/all/list?task=${TASK}`,
    );
    expect(taskLinkUrl('http://localhost:3000', TASK, '/presets/inbox/list')).toBe(
      `http://localhost:3000/presets/inbox/list?task=${TASK}`,
    );
  });
});

describe('dialogEntryOf', () => {
  test('the depth an entry was opened at, and whether a page entry lies behind the dialog', () => {
    expect(dialogEntryOf({ dialogDepth: 0, dialogOverPage: true })).toEqual({
      depth: 0,
      overPage: true,
    });
    expect(dialogEntryOf({ dialogDepth: 2, dialogOverPage: false, back: '/x' })).toEqual({
      depth: 2,
      overPage: false,
    });
  });

  test("null for an entry the app didn't open a dialog in (a link, a typed address)", () => {
    expect(dialogEntryOf(null)).toBeNull();
    expect(dialogEntryOf({ back: null })).toBeNull();
    expect(dialogEntryOf({ dialogDepth: -1, dialogOverPage: true })).toBeNull();
    expect(dialogEntryOf({ dialogDepth: '1', dialogOverPage: true })).toBeNull();
  });
});

describe('history states', () => {
  test('a dialog opened over the page starts at depth 0', () => {
    expect(openedState()).toEqual({ dialogDepth: 0, dialogOverPage: true });
  });

  test('a linked task goes one deeper', () => {
    expect(linkedState({ depth: 0, overPage: true })).toEqual({
      dialogDepth: 1,
      dialogOverPage: true,
    });
    expect(linkedState({ depth: 2, overPage: false })).toEqual({
      dialogDepth: 3,
      dialogOverPage: false,
    });
  });

  test('from a dialog that came with the address, a linked task is depth 1 with no page behind', () => {
    expect(linkedState(null)).toEqual({ dialogDepth: 1, dialogOverPage: false });
  });
});

describe('closeStep', () => {
  test("goes back past the dialog's entries, to the page it was opened over", () => {
    expect(closeStep({ depth: 0, overPage: true })).toEqual({ back: 1, thenReplace: false });
    expect(closeStep({ depth: 2, overPage: true })).toEqual({ back: 3, thenReplace: false });
  });

  test('a dialog that came with the address: back to its first task, then the address without it', () => {
    expect(closeStep(null)).toEqual({ back: 0, thenReplace: true });
    expect(closeStep({ depth: 2, overPage: false })).toEqual({ back: 2, thenReplace: true });
  });
});
