import type { Id } from '@tdl/domain';

/** Whether nothing on the page has focus, as once what had it has gone. */
export function focusIsLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

/**
 * Focuses a task's row in `root`, or the first row for null: its checkbox, or its title where the
 * user can't complete it. Whether there is such a row.
 */
export function focusTaskRow(root: HTMLElement | undefined, id: Id | null): boolean {
  const row = id === null ? '[data-task-id]' : `[data-task-id="${CSS.escape(id)}"]`;
  const target = root?.querySelector<HTMLElement>(`${row} :is([role="checkbox"], a)`) ?? null;
  target?.focus();
  return target !== null;
}
