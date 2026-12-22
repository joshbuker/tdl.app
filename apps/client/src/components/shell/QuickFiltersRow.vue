<template>
  <!-- On phones the row scrolls sideways once it holds the filters (plan 4). -->
  <q-toolbar class="no-wrap overflow-auto">
    <q-btn
      flat
      dense
      no-caps
      icon="filter_list"
      :label="$t('placeholders.quickFilters')"
      :to="placeholderPath('quickFilters')"
    />
  </q-toolbar>
</template>

<script setup lang="ts">
import { placeholderPath } from '@/shell/placeholders.ts';

// Quick filters, under the header of a preset's page at every width. Until plan 4 builds them,
// one control opens their placeholder.
</script>
