// The keyboard shortcuts (Keyboard shortcuts spec): which action a key press asks for, if any.
// Plan 25 makes them changeable; until then these are the defaults.

export type ShortcutAction = 'undo' | 'search' | 'palette' | 'addTask';

/** The parts of a `KeyboardEvent` a shortcut depends on. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export interface ShortcutContext {
  /** A text field has focus: keys are typing, except the palette's. */
  typing: boolean;
  /** A dialog a shortcut opened is open: no shortcut opens another on top of it. */
  dialogOpen: boolean;
  /**
   * Task detail is open, which no shortcut opened: search and the palette (one box) open over
   * it, with the task's commands; "q" doesn't.
   */
  overTask: boolean;
  /** macOS and iOS use Cmd where others use Ctrl. */
  mac: boolean;
}

/**
 * The action a key press asks for, or null. Undo (Ctrl+Z, Cmd+Z on macOS) and the single keys
 * don't fire while typing, so the text field's own undo and typing work; the palette (Ctrl+K) does.
 */
export function shortcutFor(event: KeyLike, context: ShortcutContext): ShortcutAction | null {
  const command = context.mac ? event.metaKey : event.ctrlKey;
  const otherCommand = context.mac ? event.ctrlKey : event.metaKey;
  if (event.altKey || otherCommand) return null;
  const key = event.key.toLowerCase();

  if (command) {
    if (event.shiftKey) return null;
    if (key === 'k') return context.dialogOpen ? null : 'palette';
    if (key === 'z') return context.typing ? null : 'undo';
    return null;
  }
  if (context.typing || context.dialogOpen) return null;
  if (event.key === '/') return 'search';
  if (key === 'q' && !event.shiftKey && !context.overTask) return 'addTask';
  return null;
}

/** Whether a platform name (`navigator.platform`, or `userAgentData.platform`) is Apple's. */
export function isMacPlatform(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}
