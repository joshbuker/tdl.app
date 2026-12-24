import type { DialogEntry } from './dialogs.ts';

// Android's back button or gesture (Edit a task spec; Dialogs in the address). The dialogs that
// live in the address set `no-route-dismiss`, so Quasar's own back-button handling would leave them
// open; the app handles the button instead (boot/back-button.ts), and this decides what it does.

/** An open dialog or menu: one of the dialogs in the address, or any other (share, a picker, ⋮). */
export type Layer = 'task' | 'create' | 'search' | 'other';

/** A dialog or menu on the page, in the order they opened; `leaving` once it has started to close. */
export interface OpenLayer {
  layer: Layer;
  leaving: boolean;
}

/** What Back does. */
export type BackAction =
  /** Close the topmost dialog or menu, as Escape does (for the dialogs in the address, as Close does). */
  | 'close-top'
  /** In task detail, back one linked task, as the dialog's Back button does. */
  | 'back-in-dialog'
  /** No dialog open: back to the previous page. */
  | 'history-back'
  /** No dialog open and no previous page: leave the app. */
  | 'leave-app';

/** The layer a dialog's `data-back-layer` names; anything else is another layer. */
export function layerOf(name: string | null): Layer {
  return name === 'task' || name === 'create' || name === 'search' ? name : 'other';
}

/** The topmost open layer: the last opened that isn't already closing. Null when none is open. */
export function topLayer(open: readonly OpenLayer[]): Layer | null {
  return open.findLast((layer) => !layer.leaving)?.layer ?? null;
}

/**
 * What Back does, given the topmost layer, task detail's history entry (its depth along the linked
 * tasks), and whether there is a previous page in the history.
 */
export function backAction(
  top: Layer | null,
  entry: DialogEntry | null,
  canGoBack: boolean,
): BackAction {
  if (top === null) return canGoBack ? 'history-back' : 'leave-app';
  if (top === 'task' && entry !== null && entry.depth > 0) return 'back-in-dialog';
  return 'close-top';
}
