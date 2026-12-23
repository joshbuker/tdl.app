import type { Id } from '@tdl/domain';
import { computed, type ComputedRef } from 'vue';
import type { RouteLocationNormalizedLoaded, RouteLocationRaw, Router } from 'vue-router';
import {
  closeStep,
  dialogEntryOf,
  dialogOf,
  linkedState,
  withDialog,
  type DialogEntry,
} from '../shell/dialogs.ts';

export interface TaskDialogHistory {
  /** The current history entry's dialog state, or null if the app didn't push it for the dialog. */
  entry: ComputedRef<DialogEntry | null>;
  /**
   * Back, once the user has moved to a linked task: the task it returns to (null if the entry
   * before shows none). Null when there's nothing to go back to.
   */
  back: ComputedRef<{ taskId: Id | null } | null>;
  /** Where choosing a linked task goes: the same page, one dialog entry deeper. */
  linkTo: (taskId: Id) => RouteLocationRaw;
  /**
   * Closes the dialog (see `closeStep`), after `beforeClose`. Does nothing while a close is
   * already under way, so two quick closes (✕ twice, or Escape and ✕) don't go back twice.
   */
  close: (beforeClose: () => Promise<void>) => Promise<void>;
}

/**
 * Task detail's history: the dialog state of each entry (shell/dialogs.ts), Back along the linked
 * tasks chosen, and Close, which leaves every entry of the dialog.
 */
export function useTaskDialogHistory(
  router: Router,
  route: RouteLocationNormalizedLoaded,
): TaskDialogHistory {
  // Read again on every navigation: the router has changed the entry by the time the route changes.
  const entry = computed(() => {
    void route.fullPath;
    return dialogEntryOf(router.options.history.state);
  });

  const back = computed(() => {
    if (entry.value === null || entry.value.depth === 0) return null;
    const previous = router.options.history.state.back;
    if (typeof previous !== 'string') return { taskId: null };
    const before = dialogOf(router.resolve(previous).query);
    return { taskId: before.kind === 'task' ? before.taskId : null };
  });

  function linkTo(taskId: Id): RouteLocationRaw {
    return {
      query: withDialog(route.query, { kind: 'task', taskId }),
      state: linkedState(entry.value),
    };
  }

  /** Goes `steps` entries back in the history, once the router has followed. */
  function goBack(steps: number): Promise<void> {
    return new Promise((resolve) => {
      const stop = router.afterEach(() => {
        stop();
        resolve();
      });
      router.go(-steps);
    });
  }

  let closing = false;
  async function close(beforeClose: () => Promise<void>): Promise<void> {
    if (closing || dialogOf(route.query).kind !== 'task') return;
    closing = true;
    try {
      await beforeClose();
      const step = closeStep(entry.value);
      if (step.back > 0) await goBack(step.back);
      if (step.thenReplace) {
        await router.replace({ query: withDialog(route.query, { kind: 'none' }) });
      }
    } finally {
      closing = false;
    }
  }

  return { entry, back, linkTo, close };
}
