import type { Id } from '@tdl/domain';
import { useRoute, type RouteLocationRaw } from 'vue-router';
import { openedState, withDialog } from '../shell/dialogs.ts';

/** A task's own address from the page showing: its dialog over this page, which Back closes. */
export function useTaskLink(): (taskId: Id) => RouteLocationRaw {
  const route = useRoute();
  return (taskId) => ({
    query: withDialog(route.query, { kind: 'task', taskId }),
    state: openedState(),
  });
}
