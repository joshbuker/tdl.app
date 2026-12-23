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
  choiceLabelKey,
  SETTING_CHOICES,
  type ChoiceField,
  type SettingsMode,
} from '@/display/settings-display.ts';

// A setting chosen from a few values (see SETTING_CHOICES), as a select.
const props = defineProps<{ mode: SettingsMode; field: F; label: string; note?: string }>();

const { t } = useI18n();

const items = computed(() =>
  SETTING_CHOICES[props.field].map((choice) => ({
    value: choice.value,
    label: t(choice.labelKey),
  })),
);

const formatChoice = (value: Settings[F]): string => t(choiceLabelKey(props.field, value));
</script>

<style scoped>
.choice {
  min-width: 150px;
}
</style>
