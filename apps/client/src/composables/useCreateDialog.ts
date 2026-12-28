import { computed, shallowRef, type ComputedRef } from 'vue';
import { useRoute } from 'vue-router';
import {
  canAddHere,
  presetListIdOf,
  presetTagIdOf,
  type CreateContext,
} from '../display/create-display.ts';
import { useApp, useDevice } from './useApp.ts';

// The create dialog has no address of its own: it opens over whatever is showing, from + Add
// task, the phone's +, the `q` shortcut and (plan 1b's Task 12) search and the command palette.
// CreateTaskDialog, mounted once in the layout, shows what's opened here.

/** What the create dialog was opened with, or null while it's closed. */
const opened = shallowRef<CreateContext | null>(null);
/** On phones, the height of the open sheet, so notices can sit above it (MainLayout). */
const sheetHeight = shallowRef(0);

export interface CreateDialog {
  open: (context: CreateContext) => void;
  close: () => void;
  /** What it was opened with, or null while it's closed. */
  context: ComputedRef<CreateContext | null>;
  sheetHeight: typeof sheetHeight;
}

export function useCreateDialog(): CreateDialog {
  return {
    open: (context) => {
      opened.value = context;
    },
    close: () => {
      opened.value = null;
    },
    context: computed(() => opened.value),
    sheetHeight,
  };
}

/**
 * + Add task on the page showing: whether it's offered there (not on a list the user can't add
 * to, or a tag that's gone), and opening the create dialog for the page's list and tag.
 */
export function useAddTaskHere(): { offered: ComputedRef<boolean>; open: () => boolean } {
  const { state } = useApp();
  const device = useDevice();
  const route = useRoute();
  const dialog = useCreateDialog();
  const presetListId = computed(() => presetListIdOf(route.params.presetId));
  const presetTagId = computed(() => presetTagIdOf(route.params.presetId));
  const offered = computed(
    () =>
      state.value.kind === 'ready' &&
      device.value !== null &&
      canAddHere(device.value, state.value.me, presetListId.value, presetTagId.value),
  );
  return {
    offered,
    open: () => {
      if (!offered.value) return false;
      dialog.open({
        kind: 'plain',
        presetListId: presetListId.value,
        presetTagId: presetTagId.value,
      });
      return true;
    },
  };
}
