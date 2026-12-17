<template>
  <q-item clickable :to="entry.path">
    <q-item-section avatar>
      <q-icon :name="entry.icon" />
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

withDefaults(defineProps<{ entry: SidebarEntry; count?: number }>(), { count: 0 });
</script>
