<template>
  <!-- Notices are Quasar notifications, shown at the bottom (above the phone's tab bar and +). -->
  <span hidden />
  <!-- The Undo notice's tooltips, with a mouse. Quasar builds the notice's buttons, so each is
       handed its button. -->
  <q-tooltip
    v-if="undoButton"
    :target="undoButton"
    class="tdl-notice-tooltip"
    anchor="top middle"
    self="bottom middle"
  >
    {{ t('notices.undoTip', { keys: undoKeys }) }}
  </q-tooltip>
  <q-tooltip
    v-if="dismissButton"
    :target="dismissButton"
    class="tdl-notice-tooltip"
    anchor="top middle"
    self="bottom middle"
  >
    {{ t('notices.dismiss') }}
  </q-tooltip>
</template>

<script setup lang="ts">
import type { NoticeText, UndoController } from '@tdl/app-core';
import { noticeDurationMs } from '@tdl/domain';
import { useQuasar } from 'quasar';
import { onBeforeUnmount, onMounted, shallowRef, watch, watchEffect, type VNode } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApp, useSettings } from '@/composables/useApp.ts';
import { useErrorNotices } from '@/composables/useNotices.ts';
import { onMac } from '@/composables/useShortcuts.ts';
import { useHeld } from '@/composables/useUndo.ts';
import { errorNoticeOf, noticeOf } from '@/shell/notices.ts';

// The notices: one Undo notice while the Undo controller holds an action, error notices, which
// stay until dismissed, and plain notices, which go after the notification duration. The
// controller owns the Undo notice's timing, so that one has no timeout of its own: it goes when
// the held action changes. `bottom` is how far above the window's
// bottom edge notices sit, in pixels, so they clear the phone's tab bar and + button.
const props = defineProps<{ bottom: number }>();
const { state } = useApp();
const held = useHeld();
const errors = useErrorNotices();
const settings = useSettings();
const $q = useQuasar();
const { t } = useI18n();

/** A notice's text, and the sentence after it, if any; a `count` parameter picks the plural form. */
const translate = (notice: NoticeText): string => {
  const params = notice.params ?? {};
  const text =
    params.count === undefined
      ? t(notice.key, params)
      : t(notice.key, params, Number(params.count));
  return notice.more === undefined ? text : t('notices.withMore', { text, more: t(notice.more) });
};

/** Updates the shown Undo notice with new props, or dismisses it when called without any. */
let undoNotice: ((props?: { message: string }) => void) | null = null;

const mouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const undoKeys = onMac() ? 'Cmd+Z' : 'Ctrl+Z';
/** The Undo notice's buttons while it shows, for their tooltips; none without a mouse. */
const undoButton = shallowRef<Element | null>(null);
const dismissButton = shallowRef<Element | null>(null);

/**
 * Keeps a button of the Undo notice in `button` once it's on the page. Spread into the button's
 * action: Quasar passes it on to the button, but its types have no room for it.
 */
const keep = (button: typeof undoButton) => ({
  onVnodeMounted: (node: VNode): void => {
    if (mouse) button.value = node.el as Element;
  },
});

/** Takes the tooltips away with their notice, which stays on the page while it fades out. */
const dropTooltips = (): void => {
  undoButton.value = null;
  dismissButton.value = null;
};

/** A press of one of the Undo notice's buttons: the notice goes, and `act` settles the change. */
const settle = (act: (undo: UndoController) => Promise<void>) => (): void => {
  undoNotice = null;
  dropTooltips();
  if (state.value.kind !== 'ready') return;
  act(state.value.undo).catch((error: unknown) => {
    console.error(error);
    errors.show(errorNoticeOf(error));
  });
};

// A new action's notice replaces the old one in place, rather than stacking while it fades out.
watch(
  held,
  (current) => {
    if (current === null) {
      undoNotice?.();
      undoNotice = null;
      dropTooltips();
      return;
    }
    const message = translate(noticeOf(current));
    if (undoNotice !== null) {
      undoNotice({ message });
      return;
    }
    undoNotice = $q.notify({
      message,
      position: 'bottom',
      timeout: 0,
      group: false,
      // One row where it fits: with two actions Quasar would always give them a row of their own.
      multiLine: false,
      classes: 'tdl-undo-notice',
      actions: [
        {
          label: t('notices.undo'),
          rounded: true,
          class: 'tdl-notice-button tdl-notice-undo',
          ...keep(undoButton),
          handler: settle((undo) => undo.undo()),
        },
        {
          icon: 'close',
          'aria-label': t('notices.dismiss'),
          round: true,
          class: 'tdl-notice-button tdl-notice-close',
          ...keep(dismissButton),
          handler: settle((undo) => undo.apply()),
        },
      ],
    });
  },
  { immediate: true },
);

let stopErrors: (() => void) | null = null;
onMounted(() => {
  stopErrors = errors.subscribe((text, kind) => {
    if (kind === 'plain') {
      $q.notify({
        message: translate(text),
        position: 'bottom',
        timeout: noticeDurationMs(settings.value.noticeDuration),
        group: false,
      });
      return;
    }
    $q.notify({
      type: 'negative',
      message: translate(text),
      position: 'bottom',
      timeout: 0,
      actions: [
        {
          label: t('notices.dismiss'),
          color: 'white',
          rounded: true,
          class: 'tdl-notice-button tdl-error-dismiss',
        },
      ],
    });
  });
});

onBeforeUnmount(() => {
  stopErrors?.();
  undoNotice?.();
});

watchEffect(() => {
  document.documentElement.style.setProperty('--tdl-notice-bottom', `${props.bottom}px`);
});
</script>

<!-- Not scoped: Quasar puts notices outside this component. -->
<style>
/* A notice's words to press have visible edges. The border is on the layer Quasar draws its own
   outlines on, so it adds nothing to the button's size. On an error's red, 70% white is over 3:1. */
.q-notification .tdl-error-dismiss::before {
  border: 1px solid rgb(255 255 255 / 70%);
}

/* The Undo notice is dark in both themes, so it has one blue and one grey: both are over 4.5:1 on
   it. */
.q-notification .tdl-notice-undo {
  color: #64b0ff;
}

.q-notification .tdl-notice-undo::before {
  border: 1px solid currentcolor;
}

/* Quasar's own tint on a button under the pointer leaves the blue under 4.5:1 on it. */
.q-notification .tdl-notice-undo.q-hoverable:hover > .q-focus-helper,
.q-notification .tdl-notice-undo.q-focusable:focus > .q-focus-helper {
  opacity: 0.08;
}

/* Quasar takes the outline off a notice's buttons (.no-outline), which leaves keyboard focus too
   faint to see on them. */
.q-notification .tdl-notice-button:focus-visible {
  outline: 2px solid #fff !important;
  outline-offset: 2px;
}

/* 16px from the text to Undo, and 10px from the ✕ to the notice's edge. */
.q-notification--standard.tdl-undo-notice {
  padding-right: 10px;
}

.q-notification--standard.tdl-undo-notice .q-notification__actions {
  flex-wrap: nowrap;
  margin-right: 0;
  padding-left: 16px;
}

/* A plain ✕ in a small circle, which shows under a mouse, with a 44px square around it that takes
   the press. */
.q-notification .tdl-notice-close {
  width: 28px;
  height: 28px;
  min-width: 28px;
  min-height: 28px;
  margin-left: 16px;
  color: #bdbdbd;
}

.q-notification .tdl-notice-close .q-icon {
  font-size: 18px;
}

.tdl-notice-close::after {
  content: '';
  position: absolute;
  inset: -8px;
}

/* Over the notices, which Quasar puts above its tooltips. Two classes, so that this wins over
   Quasar's `.q-tooltip` whichever stylesheet comes last. */
.q-tooltip.tdl-notice-tooltip {
  z-index: 9501;
}
</style>
