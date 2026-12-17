<template>
  <q-list>
    <NavigationEntry v-for="entry in sections.presets" :key="entry.key" :entry="entry" />

    <q-item-label header>{{ $t('nav.savedFilters') }}</q-item-label>
    <NavigationEntry v-for="entry in sections.savedFilters" :key="entry.key" :entry="entry" />

    <q-item-label header>{{ $t('layout.lists') }}</q-item-label>
    <NavigationEntry v-for="entry in sections.lists" :key="entry.key" :entry="entry" />
    <NewListInput />

    <q-item-label header>{{ $t('nav.tags') }}</q-item-label>
    <NavigationEntry v-for="entry in sections.tags" :key="entry.key" :entry="entry" />

    <q-separator spaced />
    <NavigationEntry
      v-for="entry in sections.bottom"
      :key="entry.key"
      :entry="entry"
      :count="entry.key === 'invitations' ? invitations.length : 0"
    />
  </q-list>
</template>

<script setup lang="ts">
import NavigationEntry from '@/components/shell/NavigationEntry.vue';
import NewListInput from '@/components/shell/NewListInput.vue';
import { useApp } from '@/composables/useApp.ts';
import { useInvitations } from '@/composables/useInvitations.ts';
import type { SidebarSections } from '@/shell/navigation.ts';

// The sidebar's entries, also shown by Browse on phones.
defineProps<{ sections: SidebarSections }>();

// The layout keeps the invitations up to date.
const { invitations } = useInvitations(useApp().controller);
</script>
