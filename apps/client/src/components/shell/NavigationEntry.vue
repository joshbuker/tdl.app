<template>
  <q-item clickable :to="entry.path">
    <q-item-section avatar>
      <q-icon :name="icon" />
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
import { computed } from 'vue';
import type { SidebarEntry } from '@/shell/navigation.ts';

const props = withDefaults(defineProps<{ entry: SidebarEntry; count?: number }>(), { count: 0 });

const ICONS: Record<string, string> = {
  inbox: 'inbox',
  today: 'today',
  upcoming: 'date_range',
  shared: 'group',
  all: 'list',
  savedFilters: 'add',
  tags: 'add',
  invitations: 'mail',
  trash: 'delete',
  editTabs: 'tab',
  settings: 'settings',
};

// Lists have no icon of their own until plan 1b.
const icon = computed(() => ICONS[props.entry.key] ?? 'tag');
</script>
