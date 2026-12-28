<template>
  <q-btn
    v-if="offered && fab"
    fab
    color="secondary"
    icon="add"
    :aria-label="$t('nav.addTask')"
    @click="open"
  />
  <q-btn
    v-else-if="offered"
    unelevated
    dense
    no-caps
    color="secondary"
    icon="add"
    :label="$t('nav.addTask')"
    @click="open"
  />
</template>

<script setup lang="ts">
import { useAddTaskHere } from '@/composables/useCreateDialog.ts';

// + Add task: in the sidebar, and floating above the tab bar on phones. It opens the create
// dialog for the list on the page, and isn't offered on a list the user can't add to, or on a tag
// that's gone. Filled with `secondary`, on which white text keeps 4.5:1 in both themes (see
// css/quasar.variables.sass).
defineProps<{ fab?: boolean }>();

const { offered, open } = useAddTaskHere();
</script>
