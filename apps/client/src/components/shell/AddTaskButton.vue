<template>
  <q-btn v-if="fab" fab color="secondary" icon="add" :to="path" :aria-label="$t('nav.addTask')" />
  <q-btn
    v-else
    unelevated
    dense
    no-caps
    color="secondary"
    icon="add"
    :label="$t('nav.addTask')"
    :to="path"
  />
</template>

<script setup lang="ts">
import { placeholderPath } from '@/shell/placeholders.ts';

// + Add task: in the sidebar, and floating above the tab bar on phones. Plan 1b makes it open the
// create dialog; until then it opens its placeholder. Filled with `secondary`, on which white text
// keeps 4.5:1 in both themes (see css/quasar.variables.sass).
defineProps<{ fab?: boolean }>();

const path = placeholderPath('addTask');
</script>
