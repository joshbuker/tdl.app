<template>
  <q-list separator>
    <ChoiceSettingRow :mode="mode" field="theme" :label="$t('settings.appearance.theme')" />
    <ChoiceSettingRow :mode="mode" field="textScale" :label="$t('settings.appearance.textScale')" />
    <ChoiceSettingRow
      :mode="mode"
      field="background"
      :label="$t('settings.appearance.background')"
      :note="$t('settings.appearance.backgroundNote')"
    />
    <q-item-label header class="text-uppercase">
      {{ $t('settings.appearance.noticesAndSounds') }}
    </q-item-label>
    <ChoiceSettingRow
      :mode="mode"
      field="noticeDuration"
      :label="$t('settings.appearance.noticeDuration')"
    />
    <SettingRow
      :mode="mode"
      field="sounds"
      :label="$t('settings.appearance.sounds')"
      :format="formatSounds"
    >
      <template #default="{ value, save }">
        <q-toggle
          :aria-label="$t('settings.appearance.soundsSwitch')"
          :model-value="value"
          @update:model-value="save"
        />
      </template>
    </SettingRow>
  </q-list>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import ChoiceSettingRow from '@/components/settings/ChoiceSettingRow.vue';
import SettingRow from '@/components/settings/SettingRow.vue';
import type { SettingsMode } from '@/display/settings-display.ts';

// Appearance: theme, text size, background, how long notices stay, and sounds. The `app` boot file
// applies them; notices arrive with Undo in plan 1b, so their duration is only stored for now.
defineProps<{ mode: SettingsMode }>();

const { t } = useI18n();

const formatSounds = (on: boolean): string =>
  on ? t('settings.appearance.soundsOn') : t('settings.appearance.soundsOff');
</script>
