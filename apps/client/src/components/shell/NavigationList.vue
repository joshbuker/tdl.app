<template>
  <q-list dense>
    <NavigationEntry v-for="entry in sections.presets" :key="entry.key" :entry="entry" />

    <SectionHeading
      :label="$t('nav.savedFilters')"
      :add-label="$t(sections.add.savedFilters.labelKey ?? '')"
      :to="sections.add.savedFilters.path"
    />
    <NavigationEntry v-for="entry in sections.savedFilters" :key="entry.key" :entry="entry" />

    <SectionHeading
      :label="$t('layout.lists')"
      :add-label="$t('layout.newList')"
      :expanded="addingList"
      @add="addingList = !addingList"
    />
    <NewListInput v-if="addingList" @done="addingList = false" />
    <NavigationEntry v-for="entry in sections.lists" :key="entry.key" :entry="entry" />

    <SectionHeading
      :label="$t('nav.tags')"
      :add-label="$t(sections.add.tags.labelKey ?? '')"
      :to="sections.add.tags.path"
    />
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
import { ref } from 'vue';
import NavigationEntry from '@/components/shell/NavigationEntry.vue';
import NewListInput from '@/components/shell/NewListInput.vue';
import SectionHeading from '@/components/shell/SectionHeading.vue';
import { useApp } from '@/composables/useApp.ts';
import { useInvitations } from '@/composables/useInvitations.ts';
import type { SidebarSections } from '@/shell/navigation.ts';

// The sidebar's entries, also shown by Browse on phones: each section under a small heading with
// + to add one, as in the navigation wireframe.
defineProps<{ sections: SidebarSections }>();

// The layout keeps the invitations up to date.
const { invitations } = useInvitations(useApp().controller);

/** Whether the New list field shows, under the Lists heading. */
const addingList = ref(false);
</script>
