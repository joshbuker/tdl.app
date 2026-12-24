<template>
  <!-- A status region that is always in the page, with the banner inside it: screen readers announce what is added to a region they already know, not a region that appears with its content. It never takes focus and doesn't block the page. -->
  <div role="status">
    <q-banner
      v-if="zones !== null"
      dense
      inline-actions
      class="zone-bar"
      :class="$q.dark.isActive ? 'bg-grey-9 text-white' : 'bg-grey-3 text-dark'"
    >
      <span class="zone-bar__text">{{ $t('timeZone.offer', text.params) }}</span>
      <template #action>
        <q-btn
          flat
          dense
          no-caps
          class="zone-bar__button text-weight-bold"
          :label="$t('timeZone.switch')"
          @click="switchZone"
        />
        <q-btn
          flat
          dense
          no-caps
          class="zone-bar__button"
          :label="$t('timeZone.keep', { account: text.params.account })"
          @click="dismiss"
        />
        <q-btn
          flat
          dense
          round
          class="zone-bar__button"
          icon="close"
          :aria-label="$t('timeZone.dismiss')"
          @click="dismiss"
        />
      </template>
    </q-banner>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useApp, useSettings } from '@/composables/useApp.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { timeZoneBarText } from '@/display/time-zone-bar.ts';
import { errorNoticeOf } from '@/shell/notices.ts';

// The offer to switch the account's time zone to the device's (Time zone spec). The app core
// decides whether to offer; this draws it.
const { state, controller } = useApp();
const settings = useSettings();
const notices = useNotices();

const zones = computed(() => {
  // Read `state` so this follows changes: the controller notifies and `startApp` triggers the state in place, which `controller.timeZoneOffer` (not reactive itself) depends on.
  void state.value;
  if (state.value.kind !== 'ready') return null;
  const device = controller.timeZoneOffer();
  return device === null ? null : { device, account: settings.value.timeZone };
});

const text = computed(() => timeZoneBarText(zones.value?.account ?? '', zones.value?.device ?? ''));

function report(error: unknown): void {
  console.error(error);
  notices.error(errorNoticeOf(error));
}

function switchZone(): void {
  const device = zones.value?.device;
  if (device === undefined) return;
  controller.setAccountSetting('timeZone', device).catch(report);
}

function dismiss(): void {
  controller.dismissTimeZoneOffer().catch(report);
}
</script>

<style scoped>
/* Slim: one line where it fits, wrapping on a phone. Buttons keep a 24 px target. */
.zone-bar {
  min-height: 0;
  padding: 4px 12px;
}

.zone-bar__button {
  min-height: 32px;
  min-width: 32px;
}
</style>
