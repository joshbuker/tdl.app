import type { Id } from '@tdl/domain';
import { computed, type ComputedRef } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import {
  closeStep,
  dialogEntryOf,
  dialogOf,
  linkedState,
  openedState,
  taskShownOf,
  withDialog,
} from '../shell/dialogs.ts';

export interface SearchDialog {
  /** Search is open; and the text in its address. */
  open: ComputedRef<boolean>;
  text: ComputedRef<string>;
  /** The task detail the search is over (the palette with its commands), or null. */
  overTaskId: ComputedRef<Id | null>;
  /** Opens search over the page (or over task detail), unless it's open already. */
  openSearch: () => Promise<void>;
  /** Keeps `text` in the address, in place, so reloading opens the same search. */
  keepText: (text: string) => Promise<void>;
  /** Closes search, back to the page (or task detail) it opened over. */
  close: () => Promise<void>;
  /** Opens a task's detail, one entry deeper, so Back returns to the search. */
  chooseTask: (taskId: Id) => Promise<void>;
}

/**
 * Search's place in the history (shell/dialogs.ts): `?search=<text>` over the page, pushed when it
 * opens and kept in place while typing; Close goes back to the entry before it.
 */
export function useSearchDialog(
  router: Router,
  route: RouteLocationNormalizedLoaded,
): SearchDialog {
  const dialog = computed(() => dialogOf(route.query));
  const open = computed(() => dialog.value.kind === 'search');
  const text = computed(() => (dialog.value.kind === 'search' ? dialog.value.text : ''));
  const overTaskId = computed(() =>
    dialog.value.kind === 'search' ? (dialog.value.overTaskId ?? null) : null,
  );
  // Read again on every navigation: the router has changed the entry by the time the route changes.
  const entry = computed(() => {
    void route.fullPath;
    return dialogEntryOf(router.options.history.state);
  });

  function searchQuery(value: string): Record<string, string> {
    const taskId = open.value ? overTaskId.value : taskShownOf(dialog.value);
    return withDialog(
      route.query,
      taskId === null
        ? { kind: 'search', text: value }
        : { kind: 'search', text: value, overTaskId: taskId },
    );
  }

  async function openSearch(): Promise<void> {
    if (open.value) return;
    await router.push({ query: searchQuery(''), state: openedState() });
  }

  async function keepText(value: string): Promise<void> {
    if (!open.value || value === text.value) return;
    // The entry's history state (its dialog depth) stays: replace keeps it.
    await router.replace({ query: searchQuery(value) });
  }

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
  async function close(): Promise<void> {
    if (closing || !open.value) return;
    closing = true;
    try {
      const taskId = overTaskId.value;
      const step = closeStep(entry.value);
      if (step.back > 0) await goBack(step.back);
      if (step.thenReplace) {
        await router.replace({
          query: withDialog(
            route.query,
            taskId === null ? { kind: 'none' } : { kind: 'task', taskId },
          ),
        });
      }
    } finally {
      closing = false;
    }
  }

  async function chooseTask(taskId: Id): Promise<void> {
    await router.push({
      query: withDialog(route.query, { kind: 'task', taskId }),
      state: linkedState(entry.value),
    });
  }

  return { open, text, overTaskId, openSearch, keepText, close, chooseTask };
}
