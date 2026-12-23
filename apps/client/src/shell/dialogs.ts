import { isId, type Id } from '@tdl/domain';

// The dialogs that open over any page (task detail, search) live in the address's query, so
// reloading or sharing the address opens the same dialog over the same page, and the browser's
// Back works (Edit a task spec). Each history entry the app pushes for a dialog carries its depth
// in the history state: 0 for the first task, one more for each linked task chosen from it.

export type DialogState =
  { kind: 'none' } | { kind: 'task'; taskId: Id } | { kind: 'search'; text: string };

/** The dialog an address's query opens: `?task=<id>` or `?search=<text>`. */
export function dialogOf(query: Record<string, unknown>): DialogState {
  if (isId(query.task)) return { kind: 'task', taskId: query.task };
  if (typeof query.search === 'string') return { kind: 'search', text: query.search };
  return { kind: 'none' };
}

/** `query` with `dialog` open in it instead of any other: the page's own query stays. */
export function withDialog(
  query: Record<string, unknown>,
  dialog: DialogState,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (key !== 'task' && key !== 'search' && typeof value === 'string') result[key] = value;
  }
  if (dialog.kind === 'task') result.task = dialog.taskId;
  if (dialog.kind === 'search') result.search = dialog.text;
  return result;
}

/** A task's link: the task over the page the app starts on (`/tasks/:id` goes there). */
export function taskLinkPath(taskId: Id, startPath: string): string {
  return `${startPath}?task=${encodeURIComponent(taskId)}`;
}

/**
 * A task's link as a full address, to copy and share: on the server's address (`base`, which
 * serves the web app), not the app's own origin, which is `https://localhost` on Android and
 * `tdl://app` on the desktop.
 */
export function taskLinkUrl(base: string, taskId: Id, startPath: string): string {
  return `${base.replace(/\/+$/, '')}${taskLinkPath(taskId, startPath)}`;
}

/**
 * A history entry of a dialog the app opened: its depth, and whether the entry before its first
 * task is the page it opened over (not so when the dialog came with the address, e.g. a link).
 */
export interface DialogEntry {
  depth: number;
  overPage: boolean;
}

/** What the app keeps in the history state of a dialog's entry. */
export interface DialogHistoryState {
  dialogDepth: number;
  dialogOverPage: boolean;
  // A history state (vue-router's HistoryState) holds plain values.
  [key: string]: number | boolean;
}

/** The dialog entry kept in a history state, or null for one the app didn't push for a dialog. */
export function dialogEntryOf(state: unknown): DialogEntry | null {
  if (typeof state !== 'object' || state === null) return null;
  const { dialogDepth, dialogOverPage } = state as Record<string, unknown>;
  if (typeof dialogDepth !== 'number' || !Number.isInteger(dialogDepth) || dialogDepth < 0) {
    return null;
  }
  return { depth: dialogDepth, overPage: dialogOverPage === true };
}

/** The history state of a dialog opened over the page. */
export function openedState(): DialogHistoryState {
  return { dialogDepth: 0, dialogOverPage: true };
}

/** The history state of a linked task chosen in the dialog of `current` (null: it came with the address). */
export function linkedState(current: DialogEntry | null): DialogHistoryState {
  return {
    dialogDepth: (current?.depth ?? 0) + 1,
    dialogOverPage: current?.overPage ?? false,
  };
}

/**
 * How Close leaves the dialog: back past its entries to the page it opened over, so the page is
 * as it was; or, when it came with the address, back to its first task and then the same address
 * without the dialog.
 */
export function closeStep(entry: DialogEntry | null): { back: number; thenReplace: boolean } {
  if (entry === null) return { back: 0, thenReplace: true };
  return entry.overPage
    ? { back: entry.depth + 1, thenReplace: false }
    : { back: entry.depth, thenReplace: true };
}
