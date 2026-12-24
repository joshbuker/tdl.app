<template>
  <!-- On phones the row scrolls sideways. -->
  <q-toolbar class="overflow-auto q-gutter-x-sm" role="group" :aria-label="label">
    <q-btn
      v-for="chip in QUICK_FILTER_CHIPS"
      :key="chip.key"
      outline
      rounded
      dense
      no-caps
      no-wrap
      padding="2px 10px"
      :icon="chip.icon ?? undefined"
      :label="$t(chip.labelKey)"
      :to="placeholderPath('quickFilters')"
    />
  </q-toolbar>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { placeholderPath, QUICK_FILTER_CHIPS } from '@/shell/placeholders.ts';

// Quick filters, under the header of a preset's page at every width: list, deadline, priority,
// next up and "+ Filter". Until plan 8 builds them, each opens their placeholder.
const { t } = useI18n();
const label = computed(() => t('placeholders.quickFilters'));
</script>
