import { onBeforeUnmount, onMounted } from 'vue';
import { isMacPlatform, shortcutFor, type ShortcutAction } from '../shell/shortcuts.ts';

/** Whether focus is in a text field, where keys are typing rather than shortcuts. */
function typingIn(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  if (!(element instanceof HTMLInputElement)) return false;
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(
    element.type,
  );
}

/** Whether this device's shortcuts use Cmd rather than Ctrl. */
export function onMac(): boolean {
  const withData = navigator as Navigator & { userAgentData?: { platform: string } };
  return isMacPlatform(withData.userAgentData?.platform ?? navigator.platform);
}

/**
 * Runs the keyboard shortcuts' actions (see shell/shortcuts.ts) while the component is mounted.
 * A handler returns whether it acted; only then is the key's default prevented. Actions without a
 * handler do nothing yet.
 */
export function useShortcuts(
  handlers: Partial<Record<ShortcutAction, () => boolean>>,
  dialogOpen: () => boolean = () => false,
  overTask: () => boolean = () => false,
): void {
  const mac = onMac();
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing) return;
    const action = shortcutFor(event, {
      typing: typingIn(document.activeElement),
      dialogOpen: dialogOpen(),
      overTask: overTask(),
      mac,
    });
    if (action === null) return;
    if (handlers[action]?.() === true) event.preventDefault();
  };
  onMounted(() => {
    window.addEventListener('keydown', onKeydown);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
  });
}
