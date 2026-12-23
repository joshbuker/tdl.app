<template>
  <q-list separator>
    <PlaceholderRow
      v-for="key in CATEGORY_PLACEHOLDERS.language"
      :key="key"
      :placeholder-key="key"
    />
    <ChoiceSettingRow :mode="mode" field="timeFormat" :label="$t('settings.language.timeFormat')" />
  </q-list>
</template>

<script setup lang="ts">
import ChoiceSettingRow from '@/components/settings/ChoiceSettingRow.vue';
import PlaceholderRow from '@/components/settings/PlaceholderRow.vue';
import { CATEGORY_PLACEHOLDERS, type SettingsMode } from '@/display/settings-display.ts';

// Language and region: language and time zone (not built yet), then 12- or 24-hour time. Times
// arrive in plan 2, so the time format is only stored for now.
defineProps<{ mode: SettingsMode }>();
</script>
