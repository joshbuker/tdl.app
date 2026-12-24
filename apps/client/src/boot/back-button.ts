import { defineBoot } from '#q-app';
import type { Router } from 'vue-router';
import { backAction, layerOf, topLayer, type OpenLayer } from '@/shell/back-button.ts';
import { dialogEntryOf } from '@/shell/dialogs.ts';

/**
 * The dialogs and menus open on the page, in the order they opened (Quasar appends each one's
 * portal as it opens). The dialogs in the address carry `data-back-layer` on their root; a dialog's
 * content (or a menu) gets a `…-leave-active` class once it starts to close.
 */
function openLayers(): OpenLayer[] {
  return [...document.querySelectorAll<HTMLElement>('.q-dialog__inner, .q-menu')].map(
    (element) => ({
      // A menu, or a dialog opened from inside another, is mounted within that dialog's own
      // element, so only a dialog's own root says which dialog it is.
      layer: element.classList.contains('q-menu')
        ? 'other'
        : layerOf(element.closest('.q-dialog')?.getAttribute('data-back-layer') ?? null),
      leaving: /-leave-(active|to)\b/.test(element.className),
    }),
  );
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
  else if (action === 'leave-app') leaveApp();
  else router.back();
}

// Android's back button or gesture (Edit a task spec; Dialogs in the address). Quasar's own
// handling is turned off (`capacitor.backButton: false` in quasar.config.ts), since it leaves the
// dialogs in the address open (`no-route-dismiss`); shell/back-button.ts decides what Back does.
export default defineBoot(({ router }) => {
  if (!import.meta.env.QUASAR_CAPACITOR_MODE) return;
  void import('@capacitor/app').then(({ App }) =>
    App.addListener('backButton', () => {
      onBack(router, () => void App.minimizeApp());
    }),
  );
});
