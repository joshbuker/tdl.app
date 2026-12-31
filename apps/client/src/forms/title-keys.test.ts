import type { TitlePart } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import type { KeyLike } from '../shell/shortcuts.ts';
import { editAction, keyAction, selectsAll, typingKind } from './title-keys.ts';

const key = (name: string, held: Partial<KeyLike> = {}): KeyLike => ({
  key: name,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
});

describe('keyAction', () => {
  const closed = { row: null, enter: 'submit' } as const;
  const chosen = { row: 1, enter: 'pick' } as const;

  test('undo and redo, on every platform and whatever the menu', () => {
    for (const menu of [null, chosen]) {
      expect(keyAction(key('z', { ctrlKey: true }), menu)).toBe('undo');
      expect(keyAction(key('z', { metaKey: true }), menu)).toBe('undo');
      expect(keyAction(key('Z', { ctrlKey: true, shiftKey: true }), menu)).toBe('redo');
      expect(keyAction(key('Z', { metaKey: true, shiftKey: true }), menu)).toBe('redo');
      expect(keyAction(key('y', { ctrlKey: true }), menu)).toBe('redo');
    }
    expect(keyAction(key('z'), null)).toBeNull();
    expect(keyAction(key('z', { ctrlKey: true, altKey: true }), null)).toBeNull();
    expect(keyAction(key('b', { ctrlKey: true }), null)).toBeNull();
  });

  test('without the menu only Enter is the title’s, with or without Shift', () => {
    expect(keyAction(key('Enter'), null)).toBe('enter');
    expect(keyAction(key('Enter', { shiftKey: true }), null)).toBe('enter');
    for (const other of ['ArrowDown', 'ArrowUp', 'Escape', 'Tab', 'a']) {
      expect(keyAction(key(other), null)).toBeNull();
    }
  });

  test('the menu takes the arrows and Escape, and Tab and Enter when a row is chosen', () => {
    expect(keyAction(key('ArrowDown'), chosen)).toBe('next');
    expect(keyAction(key('ArrowUp'), chosen)).toBe('previous');
    expect(keyAction(key('Escape'), chosen)).toBe('leaveMenu');
    expect(keyAction(key('Tab'), chosen)).toBe('pick');
    expect(keyAction(key('Enter'), chosen)).toBe('pick');
    expect(keyAction(key('a'), chosen)).toBeNull();
  });

  test('with no row chosen Tab moves on, and Enter adds, or waits for a choice', () => {
    expect(keyAction(key('Tab'), closed)).toBeNull();
    expect(keyAction(key('Enter'), closed)).toBe('enter');
    expect(keyAction(key('Enter'), { row: null, enter: 'wait' })).toBe('wait');
  });

  test('a key held with another is not the menu’s', () => {
    for (const held of [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }]) {
      expect(keyAction(key('ArrowDown', held), chosen)).toBeNull();
      expect(keyAction(key('Tab', held), chosen)).toBeNull();
      expect(keyAction(key('Enter', held), chosen)).toBe('enter');
    }
  });
});

describe('editAction', () => {
  // "Call tomorrow ok"
  const tomorrow: TitlePart = {
    start: 5,
    end: 13,
    kind: 'list',
    name: { id: 'any' },
  };
  const edit = (inputType: string, caret: number | null, cancelable = true) =>
    editAction({ inputType, cancelable }, [tomorrow], caret);

  test('the browser’s own undo and redo are the title’s', () => {
    expect(edit('historyUndo', 3)).toEqual({ kind: 'undo' });
    expect(edit('historyRedo', null)).toEqual({ kind: 'redo' });
  });

  test('a title has no line breaks', () => {
    expect(edit('insertLineBreak', 3)).toEqual({ kind: 'ignore' });
    expect(edit('insertParagraph', 3)).toEqual({ kind: 'ignore' });
  });

  test('the first Backspace or Delete at a cell only dismisses it', () => {
    expect(edit('deleteContentBackward', 13)).toEqual({ kind: 'dismiss', part: tomorrow });
    expect(edit('deleteContentForward', 5)).toEqual({ kind: 'dismiss', part: tomorrow });
    expect(edit('deleteContentBackward', 5)).toBeNull();
    expect(edit('deleteContentForward', 13)).toBeNull();
  });

  test('a selection, an edit that can’t be stopped, and typing are the browser’s', () => {
    expect(edit('deleteContentBackward', null)).toBeNull();
    expect(edit('deleteContentBackward', 13, false)).toBeNull();
    expect(edit('insertText', 13)).toBeNull();
    expect(edit('deleteWordBackward', 13)).toBeNull();
  });
});

describe('typingKind', () => {
  test('a word being composed, else letters, deletions and the rest', () => {
    expect(typingKind({ inputType: 'insertCompositionText', isComposing: true })).toBe('compose');
    expect(typingKind({ inputType: 'insertText', isComposing: true })).toBe('compose');
    expect(typingKind({ inputType: 'insertText', isComposing: false })).toBe('insert');
    expect(typingKind({ inputType: 'deleteWordBackward', isComposing: false })).toBe('delete');
    expect(typingKind({ inputType: 'insertReplacementText', isComposing: false })).toBe('other');
  });
});

test('Ctrl+A or ⌘A selects all of a title that can only be read', () => {
  expect(selectsAll(key('a', { ctrlKey: true }))).toBe(true);
  expect(selectsAll(key('A', { metaKey: true }))).toBe(true);
  for (const other of [
    key('a'),
    key('a', { ctrlKey: true, shiftKey: true }),
    key('a', { ctrlKey: true, altKey: true }),
    key('c', { ctrlKey: true }),
  ]) {
    expect(selectsAll(other)).toBe(false);
  }
});
