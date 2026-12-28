import { onBeforeUnmount, onMounted } from 'vue';
import { unsavedEdits } from '../forms/unsaved-edits.ts';

/**
 * Calls `save` when the tab is hidden, closed or reloaded, while the component is mounted, so
 * typing that hasn't been saved yet isn't lost. It's best effort: the browser may end the page
 * before the device's storage has finished writing. Logging out calls it too, and waits for it:
 * `save` rejects if the text couldn't be saved.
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
  let unregister = (): void => undefined;
  onMounted(() => {
    unregister = unsavedEdits.add(save);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', run);
  });
  onBeforeUnmount(() => {
    unregister();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', run);
  });
}
