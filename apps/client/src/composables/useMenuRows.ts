import { nextTick, ref } from 'vue';
import { movePick } from '../forms/tag-picker.ts';

/**
 * A menu's rows (`data-row`, numbered from 0) as one stop for Tab: the arrow keys move through
 * them, and Tab goes to `reachable`, the row they were on last.
 */
export function useMenuRows(menu: () => HTMLElement | undefined, count: () => number) {
  const reachable = ref(0);

  function focusRow(index: number): void {
    menu()?.querySelector<HTMLElement>(`[data-row="${index}"]`)?.focus();
  }

  function onKeydown(event: KeyboardEvent): void {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (row === null) return;
    const next = movePick(Number(row.dataset['row']), count(), event.key);
    if (next === null) return;
    event.preventDefault();
    reachable.value = Math.max(next, 0);
    void nextTick(() => focusRow(reachable.value));
  }

  return { reachable, focusRow, onKeydown };
}
