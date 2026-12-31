import type { DialogEntry } from './dialogs.ts';

// Android's back button or gesture (Edit a task spec; Dialogs in the address). The dialogs that
// live in the address set `no-route-dismiss`, so Quasar's own back-button handling would leave them
// open; the app handles the button instead (boot/back-button.ts), and this decides what it does.

/**
 * An open dialog, menu or tooltip: one of the dialogs in the address, the menu of lists or tags of
 * a title being typed, or any other (share, a picker, ⋮).
 */
export type Layer = 'task' | 'create' | 'search' | 'name-menu' | 'other';

/** A dialog or menu on the page, in the order they opened; `leaving` once it has started to close. */
export interface OpenLayer {
  layer: Layer;
  leaving: boolean;
}

/**
 * What the page says about one open dialog, menu or tooltip: the element's classes and its own
 * `data-back-layer` (only a title's menu has one), and the root of the dialog it sits in (its
 * `data-back-layer` and classes), or null outside any dialog.
 */
export interface LayerElement {
  className: string;
  backLayer: string | null;
  dialog: { backLayer: string | null; className: string } | null;
}

/**
 * The layers on the page, in the order they opened. A menu or tooltip is another layer, even
 * inside a dialog (Quasar mounts nested ones within the dialog's element), so only a dialog's own
 * root says which dialog it is, and only a title's menu names itself. A dialog without a backdrop (`seamless`, such as the "session
 * ended" bar) is skipped: Quasar doesn't give it Escape, so it can't be closed that way. One
 * leaving has a `…-leave-active` or `…-leave-to` class.
 */
export function openLayersOf(elements: readonly LayerElement[]): OpenLayer[] {
  const isDialog = (element: LayerElement): boolean =>
    element.className.split(/\s+/).includes('q-dialog__inner');
  return elements
    .filter(
      (element) =>
        !isDialog(element) ||
        !element.dialog?.className.split(/\s+/).includes('q-dialog--seamless'),
    )
    .map((element) => ({
      layer: layerOf(isDialog(element) ? (element.dialog?.backLayer ?? null) : element.backLayer),
      leaving: /-leave-(active|to)\b/.test(element.className),
    }));
}

/** What Back does. */
export type BackAction =
  /** Close the topmost dialog or menu, as Escape does (for the dialogs in the address, as Close does). */
  | 'close-top'
  /** Close the menu of names in a title, as its own Escape does: it doesn't hear the window's. */
  | 'close-name-menu'
  /** In task detail, back one linked task, as the dialog's Back button does. */
  | 'back-in-dialog'
  /** No dialog open: back to the previous page. */
  | 'history-back'
  /** No dialog open and no previous page: leave the app. */
  | 'leave-app';

const NAMED_LAYERS: readonly Layer[] = ['task', 'create', 'search', 'name-menu'];

/** The layer a `data-back-layer` names; anything else is another layer. */
export function layerOf(name: string | null): Layer {
  return NAMED_LAYERS.find((layer) => layer === name) ?? 'other';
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
  if (top === 'name-menu') return 'close-name-menu';
  if (top === 'task' && entry !== null && entry.depth > 0) return 'back-in-dialog';
  return 'close-top';
}
