import { useQuasar } from 'quasar';
import { computed } from 'vue';
import type TaskRowMenu from '../components/TaskRowMenu.vue';

type RowMenu = InstanceType<typeof TaskRowMenu>;

/**
 * Opens the menus of a page's task rows (TaskRowMenu) on phones, and in windows as narrow, where
 * they have no ⋮: by a long press, or a right click. Rows go by a key of their own, as a task can
 * have several. Each row (`data-task-id`) takes `v-touch-hold="onHold(key)"`, whose long press
 * Quasar keeps from being a click too, `@contextmenu="onContextMenu($event, key)"` and, while
 * `phone`, the class `holdable-row`; its menu takes `:ref="menuRef(key)"`.
 */
export function useRowMenus() {
  const $q = useQuasar();
  const phone = computed(() => $q.screen.lt.sm);
  const menus = new Map<string, RowMenu>();

  function menuRef(key: string): (menu: unknown) => void {
    return (menu) => {
      if (menu === null) menus.delete(key);
      else menus.set(key, menu as RowMenu);
    };
  }

  /** Does nothing if it is open already: a long press can ask twice. */
  function openMenu(key: string): void {
    const menu = menus.get(key);
    const row = (menu?.$el as HTMLElement | undefined)?.closest('[data-task-id]');
    // A press on the row may not have given it focus: then its title gets it when the menu closes.
    const held = row?.contains(document.activeElement) === true;
    menu?.open(held ? undefined : (row?.querySelector('a') ?? undefined));
  }

  function onHold(key: string): (() => void) | undefined {
    return phone.value
      ? () => {
          openMenu(key);
        }
      : undefined;
  }

  /** A right click, or a long press where the browser says so itself (Android): in place of its menu for links. */
  function onContextMenu(event: Event, key: string): void {
    if (!phone.value) return;
    event.preventDefault();
    openMenu(key);
  }

  return { phone, menuRef, onHold, onContextMenu };
}
