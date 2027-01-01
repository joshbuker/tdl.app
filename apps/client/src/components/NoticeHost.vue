<template>
  <!-- Notices are Quasar notifications, shown at the bottom (above the phone's tab bar and +). -->
  <span hidden />
</template>

<script setup lang="ts">
import type { NoticeText, UndoController } from '@tdl/app-core';
import { noticeDurationMs } from '@tdl/domain';
import { useQuasar } from 'quasar';
import { onBeforeUnmount, onMounted, watch, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApp, useSettings } from '@/composables/useApp.ts';
import { useErrorNotices } from '@/composables/useNotices.ts';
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

/** A press of one of the Undo notice's buttons: the notice goes, and `act` settles the change. */
const settle = (act: (undo: UndoController) => Promise<void>) => (): void => {
  undoNotice = null;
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
          color: 'white',
          rounded: true,
          class: 'tdl-notice-button',
          handler: settle((undo) => undo.undo()),
        },
        {
          icon: 'close',
          'aria-label': t('notices.dismiss'),
          color: 'white',
          round: true,
          class: 'tdl-notice-button tdl-notice-close',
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
          class: 'tdl-notice-button',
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
/* A notice's buttons have visible edges. The border is on the layer Quasar draws its own outlines
   on, so it adds nothing to the button's size. At 70% white it's over 3:1 on an error's red, and
   the Undo notice's dark grey takes less. */
.q-notification .tdl-notice-button::before {
  border: 1px solid rgb(255 255 255 / 70%);
}

/* Quasar takes the outline off a notice's buttons (.no-outline), which leaves keyboard focus too
   faint to see on them. */
.q-notification .tdl-notice-button:focus-visible {
  outline: 2px solid #fff !important;
  outline-offset: 2px;
}

.q-notification.tdl-undo-notice .tdl-notice-button::before {
  border-color: rgb(255 255 255 / 55%);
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

/* A small circle, with a 44px square around it that takes the press. */
.q-notification .tdl-notice-close {
  width: 28px;
  height: 28px;
  min-width: 28px;
  min-height: 28px;
  margin-left: 24px;
}

.q-notification .tdl-notice-close .q-icon {
  font-size: 18px;
}

.tdl-notice-close::after {
  content: '';
  position: absolute;
  inset: -8px;
}
</style>
