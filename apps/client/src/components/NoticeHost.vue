<template>
  <!-- Notices are Quasar notifications, shown at the bottom (above the phone's tab bar and +). -->
  <span hidden />
</template>

<script setup lang="ts">
import type { NoticeText } from '@tdl/app-core';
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
      actions: [
        {
          label: t('notices.undo'),
          color: 'white',
          handler: () => {
            undoNotice = null;
            if (state.value.kind !== 'ready') return;
            state.value.undo.undo().catch((error: unknown) => {
              console.error(error);
              errors.show(errorNoticeOf(error));
            });
          },
        },
        {
          icon: 'close',
          'aria-label': t('notices.dismiss'),
          color: 'white',
          // As wide to press as Undo: an icon alone makes a narrower button.
          style: 'min-width: 5em',
          handler: () => {
            undoNotice = null;
            if (state.value.kind !== 'ready') return;
            state.value.undo.apply().catch((error: unknown) => {
              console.error(error);
              errors.show(errorNoticeOf(error));
            });
          },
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
      actions: [{ label: t('notices.dismiss'), color: 'white' }],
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
