<template>
  <!-- Dense here too, as the list rows wrap it beside their ⋮ and q-list only styles its children. -->
  <q-item clickable dense :to="entry.path">
    <q-item-section side>
      <q-icon :name="entry.icon" :style="color === undefined ? undefined : { color }" />
    </q-item-section>
    <q-item-section>{{
      entry.labelKey === null ? entry.label : $t(entry.labelKey)
    }}</q-item-section>
    <q-item-section v-if="count > 0" side>
      <q-badge color="negative" :label="count" />
    </q-item-section>
  </q-item>
</template>

<script setup lang="ts">
import type { SidebarEntry } from '@/shell/navigation.ts';

// One place in the sidebar or Browse: its icon (tinted with `color`, for a list), its name, and a
// count when there is one.
withDefaults(defineProps<{ entry: SidebarEntry; count?: number; color?: string | undefined }>(), {
  count: 0,
  color: undefined,
});
</script>
