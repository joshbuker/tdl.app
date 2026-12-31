import { defineBoot } from '#q-app';
import type { Router } from 'vue-router';
import { backAction, openLayersOf, topLayer, type OpenLayer } from '@/shell/back-button.ts';
import { dialogEntryOf } from '@/shell/dialogs.ts';

/** The menu of lists or tags of the title being typed (NameMenu.vue). */
const NAME_MENU = '[data-back-layer="name-menu"]';

/**
 * The dialogs, menus and tooltips open on the page, in the order they opened (Quasar appends each
 * one's portal as it opens, and a title's menu is in its dialog); shell/back-button.ts reads which
 * layer each is.
 */
function openLayers(): OpenLayer[] {
  const selector = `.q-dialog__inner, .q-menu, .q-tooltip, ${NAME_MENU}`;
  return openLayersOf(
    [...document.querySelectorAll<HTMLElement>(selector)].map((element) => {
      const dialog = element.closest('.q-dialog');
      return {
        className: element.className,
        backLayer: element.getAttribute('data-back-layer'),
        dialog: dialog && {
          backLayer: dialog.getAttribute('data-back-layer'),
          className: dialog.className,
        },
      };
    }),
  );
}

/** Asks the menu to close. Escape sent to the window wouldn't reach the title, which has focus. */
function closeNameMenu(): void {
  document.querySelector(NAME_MENU)?.dispatchEvent(new CustomEvent('close-name-menu'));
}

/**
 * Closes the topmost dialog or menu as Escape does: Quasar hands Escape to the one opened last
 * (and a persistent dialog stays open, as it did with Quasar's own back-button handling). The
 * dialogs in the address close on Escape the way their Close button does.
 */
function closeTop(): void {
  for (const type of ['keydown', 'keyup']) {
    window.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27 }));
  }
}

function onBack(router: Router, leaveApp: () => void): void {
  const { state } = router.options.history;
  const action = backAction(
    topLayer(openLayers()),
    dialogEntryOf(state),
    typeof state.back === 'string',
  );
  if (action === 'close-top') closeTop();
  else if (action === 'close-name-menu') closeNameMenu();
  else if (action === 'leave-app') leaveApp();
  else router.back();
}

// Android's back button or gesture (Edit a task spec; Dialogs in the address). Quasar's own
// handling is turned off (`capacitor.backButton: false` in quasar.config.ts), since it leaves the
// dialogs in the address open (`no-route-dismiss`); shell/back-button.ts decides what Back does.
export default defineBoot(({ router }) => {
  if (!import.meta.env.QUASAR_CAPACITOR_MODE) return;
  // If the plugin fails to load, Back keeps Android's default handling; say why.
  import('@capacitor/app')
    .then(({ App }) =>
      App.addListener('backButton', () => {
        onBack(router, () => void App.minimizeApp());
      }),
    )
    .catch((error: unknown) => {
      console.error(error);
    });
});
