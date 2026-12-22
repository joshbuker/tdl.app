<template>
  <nav :aria-label="$t('layout.navigation')">
    <div class="row no-wrap q-gutter-sm q-pa-sm">
      <AddTaskButton class="col" />
      <q-btn
        class="col"
        outline
        dense
        no-caps
        icon="search"
        :label="$t('nav.search')"
        :to="placeholderPath('search')"
      />
    </div>
    <NavigationList :sections="sections" />
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AddTaskButton from '@/components/shell/AddTaskButton.vue';
import NavigationList from '@/components/shell/NavigationList.vue';
import { useNavigationLists, useSettings } from '@/composables/useApp.ts';
import { sidebarSections } from '@/shell/navigation.ts';
import { placeholderPath } from '@/shell/placeholders.ts';

// The sidebar on wide screens (MainLayout puts it in a drawer): + Add task and Search, then the
// presets, saved filters, lists, tags, and Invitations, Trash and Settings.
const lists = useNavigationLists();
const settings = useSettings();

const sections = computed(() => sidebarSections(settings.value, lists.value));
</script>
