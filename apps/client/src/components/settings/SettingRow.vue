<template>
  <q-item>
    <q-item-section>
      <q-item-label :id="labelId">{{ label }}</q-item-label>
      <q-item-label v-if="note" caption>{{ note }}</q-item-label>
      <q-item-label v-if="mode === 'account' && view.overriddenHere" caption>
        <q-icon name="smartphone" /> {{ $t('settings.row.overriddenHere') }}
      </q-item-label>
      <q-item-label v-if="mode === 'device' && view.followsAccount" caption>
        {{ $t('settings.row.sameAsAccount') }}
      </q-item-label>
      <q-item-label v-if="mode === 'device' && !view.followsAccount" caption>
        <span>{{
          $t('settings.row.accountValue', { value: format(view.accountValue as Settings[F]) })
        }}</span>
        <q-btn
          flat
          dense
          no-caps
          color="primary"
          padding="0 4px"
          :label="$t('settings.row.useAccount')"
          :aria-label="$t('settings.row.useAccountFor', { setting: label })"
          @click="useAccount"
        />
      </q-item-label>
      <!-- Controls that need the room (several toggles or selects) sit beneath the label. -->
      <div v-if="stacked" role="group" :aria-labelledby="labelId" class="q-mt-xs">
        <slot :value="view.value as Settings[F]" :save="save" />
      </div>
      <div v-if="error !== null" role="alert" class="text-negative">{{ $t(error) }}</div>
    </q-item-section>
    <!-- One compact control sits on the right, as in the settings wireframe. -->
    <q-item-section v-if="!stacked" side>
      <div role="group" :aria-labelledby="labelId">
        <slot :value="view.value as Settings[F]" :save="save" />
      </div>
    </q-item-section>
  </q-item>
</template>

<script setup lang="ts" generic="F extends SettingField">
import type { Settings } from '@tdl/domain';
import { computed, ref, useId } from 'vue';
import { useApp } from '@/composables/useApp.ts';
import {
  settingRowView,
  type SettingField,
  type SettingsMode,
} from '@/display/settings-display.ts';
import { followAccount, saveSettings } from '@/forms/setting-changes.ts';

// One setting in Settings: its label, its control (the slot, given the value to show and `save`) on
// the right or beneath,
// and what the mode notes: in Account mode that this device uses its own value; in This device
// mode "Same as account", or the account's value with "Use account".
const props = defineProps<{
  mode: SettingsMode;
  field: F;
  label: string;
  /** The account's value, as text, shown beneath in This device mode. */
  format: (value: Settings[F]) => string;
  /** A line beneath the label about the setting. */
  note?: string | undefined;
  /** The control beneath the label rather than on the right. */
  stacked?: boolean;
}>();

defineSlots<{
  default(props: { value: Settings[F]; save: (value: Settings[F]) => Promise<void> }): unknown;
}>();

const { state, controller } = useApp();
const labelId = useId();
const error = ref<string | null>(null);

// Read again on every change: the controller notifies through the app state.
const view = computed(() => {
  void state.value;
  return settingRowView(props.mode, props.field, controller);
});

async function save(value: Settings[F]): Promise<void> {
  error.value = await saveSettings(controller, props.mode, [{ field: props.field, value }]);
}

async function useAccount(): Promise<void> {
  error.value = await followAccount(controller, props.field);
}
</script>
