import { describe, expect, test } from 'vitest';
import { isMacPlatform, shortcutFor, type KeyLike } from './shortcuts.ts';

const key = (k: string, modifiers: Partial<Omit<KeyLike, 'key'>> = {}): KeyLike => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers,
});

const idle = { typing: false, dialogOpen: false, overTask: false, mac: false };
const typing = { ...idle, typing: true };
const inDialog = { ...idle, dialogOpen: true };
const overTask = { ...idle, overTask: true };
const mac = { ...idle, mac: true };

describe('shortcutFor', () => {
  test('Ctrl+Z undoes when no text field is focused', () => {
    expect(shortcutFor(key('z', { ctrlKey: true }), idle)).toBe('undo');
  });

  test("Ctrl+Z is the text field's own undo while typing", () => {
    expect(shortcutFor(key('z', { ctrlKey: true }), typing)).toBeNull();
  });

  test('Cmd+Z undoes on macOS, and Ctrl+Z does not', () => {
    expect(shortcutFor(key('z', { metaKey: true }), mac)).toBe('undo');
    expect(shortcutFor(key('z', { ctrlKey: true }), mac)).toBeNull();
    expect(shortcutFor(key('z', { metaKey: true }), idle)).toBeNull();
  });

  test('Ctrl+Shift+Z and Ctrl+Alt+Z are not undo', () => {
    expect(shortcutFor(key('Z', { ctrlKey: true, shiftKey: true }), idle)).toBeNull();
    expect(shortcutFor(key('z', { ctrlKey: true, altKey: true }), idle)).toBeNull();
  });

  test('Ctrl+Z still undoes with Caps Lock on', () => {
    expect(shortcutFor(key('Z', { ctrlKey: true }), idle)).toBe('undo');
  });

  test('"/" opens search when no text field is focused', () => {
    expect(shortcutFor(key('/'), idle)).toBe('search');
    expect(shortcutFor(key('/'), typing)).toBeNull();
  });

  test('Ctrl+K opens the palette, even while typing', () => {
    expect(shortcutFor(key('k', { ctrlKey: true }), idle)).toBe('palette');
    expect(shortcutFor(key('k', { ctrlKey: true }), typing)).toBe('palette');
    expect(shortcutFor(key('k', { metaKey: true }), mac)).toBe('palette');
  });

  test('"q" adds a task when no text field is focused and no dialog is open', () => {
    expect(shortcutFor(key('q'), idle)).toBe('addTask');
    expect(shortcutFor(key('q'), typing)).toBeNull();
    expect(shortcutFor(key('q', { ctrlKey: true }), idle)).toBeNull();
  });

  test('nothing opens over a dialog a shortcut opened', () => {
    expect(shortcutFor(key('q'), inDialog)).toBeNull();
    expect(shortcutFor(key('/'), inDialog)).toBeNull();
    expect(shortcutFor(key('k', { ctrlKey: true }), inDialog)).toBeNull();
  });

  test('over task detail, which no shortcut opened, "/" and Ctrl+K open search; "q" does not', () => {
    expect(shortcutFor(key('/'), overTask)).toBe('search');
    expect(shortcutFor(key('k', { ctrlKey: true }), { ...overTask, typing: true })).toBe('palette');
    expect(shortcutFor(key('q'), overTask)).toBeNull();
    expect(shortcutFor(key('z', { ctrlKey: true }), overTask)).toBe('undo');
  });

  test('other keys are not shortcuts', () => {
    expect(shortcutFor(key('a'), idle)).toBeNull();
    expect(shortcutFor(key('Enter'), idle)).toBeNull();
  });
});

describe('isMacPlatform', () => {
  test('macOS and iOS use Cmd', () => {
    expect(isMacPlatform('MacIntel')).toBe(true);
    expect(isMacPlatform('macOS')).toBe(true);
    expect(isMacPlatform('iPhone')).toBe(true);
  });

  test('others use Ctrl', () => {
    expect(isMacPlatform('Linux x86_64')).toBe(false);
    expect(isMacPlatform('Win32')).toBe(false);
    expect(isMacPlatform('')).toBe(false);
  });
});
