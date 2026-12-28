import { onBeforeUnmount, onMounted } from 'vue';
import { unsavedEdits } from '../forms/unsaved-edits.ts';

/**
 * Calls `save` before the user is logged out, while the component is mounted, so what's typed is
 * saved or counted as a change that would be lost: `save` rejects if it couldn't be saved.
 */
export function useSaveBeforeLogOut(save: () => Promise<void>): void {
  let unregister = (): void => undefined;
  onMounted(() => {
    unregister = unsavedEdits.add(save);
  });
  onBeforeUnmount(() => {
    unregister();
  });
}

/**
 * Calls `save` when the tab is hidden, closed or reloaded, while the component is mounted, so
 * typing that hasn't been saved yet isn't lost. It's best effort: the browser may end the page
 * before the device's storage has finished writing. Logging out calls it too (see
 * `useSaveBeforeLogOut`).
 */
export function useSaveWhenHidden(save: () => Promise<void>): void {
  const run = (): void => {
    save().catch((error: unknown) => {
      console.error(error);
    });
  };
  const onVisibility = (): void => {
    if (document.visibilityState === 'hidden') run();
  };
  useSaveBeforeLogOut(save);
  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', run);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', run);
  });
}
