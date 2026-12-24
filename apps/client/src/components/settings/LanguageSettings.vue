<template>
  <q-list separator>
    <PlaceholderRow
      v-for="key in CATEGORY_PLACEHOLDERS.language"
      :key="key"
      :placeholder-key="key"
    />
    <TimeZoneRow />
    <ChoiceSettingRow :mode="mode" field="timeFormat" :label="$t('settings.language.timeFormat')" />
    <ChoiceSettingRow :mode="mode" field="weekStart" :label="$t('settings.language.weekStart')" />
  </q-list>
</template>

<script setup lang="ts">
import ChoiceSettingRow from '@/components/settings/ChoiceSettingRow.vue';
import TimeZoneRow from '@/components/settings/TimeZoneRow.vue';
import PlaceholderRow from '@/components/settings/PlaceholderRow.vue';
import { CATEGORY_PLACEHOLDERS, type SettingsMode } from '@/display/settings-display.ts';

// Language and region: language (not built yet), the account's time zone, then 12- or 24-hour time
// and the first day of the week.
defineProps<{ mode: SettingsMode }>();
</script>
