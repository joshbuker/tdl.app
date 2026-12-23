import type { Held, UndoController } from '@tdl/app-core';
import { onBeforeUnmount, onMounted, shallowRef, watch, type ShallowRef } from 'vue';
import { useApp } from './useApp.ts';

/**
 * The action the Undo controller holds while its notice shows, or null; followed as it changes.
 * The controller owns the timing: the UI only reflects this.
 */
export function useHeld(): ShallowRef<Held | null> {
  const { state } = useApp();
  const held = shallowRef<Held | null>(null);
  watch(
    (): UndoController | null => (state.value.kind === 'ready' ? state.value.undo : null),
    (undo, _, onCleanup) => {
      held.value = undo?.held() ?? null;
      if (undo === null) return;
      onCleanup(
        undo.onChange(() => {
          held.value = undo.held();
        }),
      );
    },
    { immediate: true },
  );
  return held;
}

/**
 * Warns before the page is closed or reloaded while a change is held (Undo spec). The change is
 * kept either way, and applied the next time the app opens. In the desktop app the main process
 * asks instead of the browser (electron-main.ts).
 */
export function useCloseWarning(held: ShallowRef<Held | null>): void {
  const warn = (event: BeforeUnloadEvent): void => {
    if (held.value === null) return;
    event.preventDefault();
    // Older browsers ask only when this is set.
    event.returnValue = '';
  };
  onMounted(() => {
    window.addEventListener('beforeunload', warn);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', warn);
  });
}
