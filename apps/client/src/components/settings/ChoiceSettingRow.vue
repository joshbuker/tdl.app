<template>
  <SettingRow :mode="mode" :field="field" :label="label" :note="note" :format="formatChoice">
    <template #default="{ value, save }">
      <!-- Compact, with no floating label: the row's label names it. -->
      <q-select
        class="choice"
        dense
        options-dense
        outlined
        emit-value
        map-options
        :aria-label="label"
        :options="items"
        :model-value="value"
        @update:model-value="save"
      />
    </template>
  </SettingRow>
</template>

<script setup lang="ts" generic="F extends ChoiceField">
import type { Settings } from '@tdl/domain';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import SettingRow from '@/components/settings/SettingRow.vue';
import {
  choiceItems,
  choiceText,
  type ChoiceField,
  type SettingsMode,
} from '@/display/settings-display.ts';

// A setting chosen from a few values (see SETTING_CHOICES); a name may take a parameter, like the weekday in "Region default (Sunday)", as a select.
const props = defineProps<{ mode: SettingsMode; field: F; label: string; note?: string }>();

const { t, locale } = useI18n();

const items = computed(() => choiceItems(props.field, locale.value, t));

const formatChoice = (value: Settings[F]): string =>
  choiceText(props.field, value, locale.value, t);
</script>

<style scoped>
.choice {
  min-width: 150px;
}
</style>
