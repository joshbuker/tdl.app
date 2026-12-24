<template>
  <q-list separator>
    <SettingRow
      :mode="mode"
      field="keepCreateOpen"
      :label="$t('settings.tasks.keepCreateOpen')"
      :note="$t('settings.tasks.keepCreateOpenNote')"
      :format="formatOnOff"
    >
      <template #default="{ value, save }">
        <q-toggle
          :aria-label="$t('settings.tasks.keepCreateOpen')"
          :model-value="value"
          @update:model-value="save"
        />
      </template>
    </SettingRow>
  </q-list>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import SettingRow from '@/components/settings/SettingRow.vue';
import type { SettingsMode } from '@/display/settings-display.ts';

// Tasks: whether the create dialog stays open after adding a task (Create a task spec). The rest
// of the category comes with plan 15.
defineProps<{ mode: SettingsMode }>();

const { t } = useI18n();

const formatOnOff = (on: boolean): string =>
  on ? t('settings.tasks.on') : t('settings.tasks.off');
</script>
