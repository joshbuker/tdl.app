import type { TitlePart } from '@tdl/domain';
import type { KeyLike } from '../shell/shortcuts.ts';
import { partToDismiss, type TypingKind } from './title-draft.ts';

// What the keys and edits in a title's box do (Natural-language entry spec). TitleBox.vue does it.

export type KeyAction =
  | 'undo'
  | 'redo'
  /** The menu's next and previous row. */
  | 'next'
  | 'previous'
  | 'leaveMenu'
  /** Picks the menu's chosen row. */
  | 'pick'
  /** Nothing: a name that several have waits for the user to choose one. */
  | 'wait'
  /** Enter for the dialog the title is in: its task is added. */
  | 'enter';

/** The open menu: the row chosen in it, if any, and what Enter does there (forms/name-menu.ts). */
export interface MenuKeys {
  row: number | null;
  enter: 'pick' | 'submit' | 'wait';
}

/** What a key does in the title, or null when it's the browser's or the dialog's. */
export function keyAction(event: KeyLike, menu: MenuKeys | null): KeyAction | null {
  const { key, ctrlKey, metaKey, altKey, shiftKey } = event;
  // The browser asks for no undo once its own list is empty, which drawing makes it.
  if ((ctrlKey || metaKey) && !altKey) {
    const letter = key.toLowerCase();
    if (letter === 'z') return shiftKey ? 'redo' : 'undo';
    if (letter === 'y') return 'redo';
  }
  if (menu !== null && !(ctrlKey || metaKey || altKey || shiftKey)) {
    if (key === 'ArrowDown') return 'next';
    if (key === 'ArrowUp') return 'previous';
    if (key === 'Escape') return 'leaveMenu';
    if (key === 'Tab') return menu.row === null ? null : 'pick';
    if (key === 'Enter' && menu.enter !== 'submit') return menu.enter;
  }
  return key === 'Enter' ? 'enter' : null;
}

/** Ctrl+A or ⌘A, which in a title that can only be read would select the whole page. */
export function selectsAll({ key, ctrlKey, metaKey, altKey, shiftKey }: KeyLike): boolean {
  return (ctrlKey || metaKey) && !altKey && !shiftKey && key.toLowerCase() === 'a';
}

export type EditAction =
  | { kind: 'undo' }
  | { kind: 'redo' }
  /** Nothing is to happen. */
  | { kind: 'ignore' }
  | { kind: 'dismiss'; part: TitlePart };

/**
 * What is done in place of an edit the browser is about to make (`beforeinput`), or null when it
 * makes it. `caret` is null when text is selected.
 */
export function editAction(
  { inputType, cancelable }: Pick<InputEvent, 'inputType' | 'cancelable'>,
  parts: readonly TitlePart[],
  caret: number | null,
): EditAction | null {
  switch (inputType) {
    case 'historyUndo':
      return { kind: 'undo' };
    case 'historyRedo':
      return { kind: 'redo' };
    case 'insertLineBreak':
    case 'insertParagraph':
      return { kind: 'ignore' };
    case 'deleteContentBackward':
    case 'deleteContentForward': {
      // The first Backspace or Delete at a cell only dismisses it. Android's keyboard selects a word
      // before it replaces it, and can't always be stopped: that's an ordinary edit.
      if (!cancelable || caret === null) return null;
      const part = partToDismiss(parts, caret, inputType === 'deleteContentBackward');
      return part === null ? null : { kind: 'dismiss', part };
    }
    default:
      return null;
  }
}

/** How the draft keeps an edit the browser made (`input`), for undo and what counts again. */
export function typingKind({
  inputType,
  isComposing,
}: Pick<InputEvent, 'inputType' | 'isComposing'>): TypingKind {
  if (isComposing) return 'compose';
  if (inputType === 'insertText') return 'insert';
  return inputType.startsWith('delete') ? 'delete' : 'other';
}
