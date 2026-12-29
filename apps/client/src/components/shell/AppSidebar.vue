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
        :to="searchTo"
      />
    </div>
    <NavigationList :sections="sections" />
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import AddTaskButton from '@/components/shell/AddTaskButton.vue';
import NavigationList from '@/components/shell/NavigationList.vue';
import {
  useNavigationLists,
  useNavigationTags,
  usePresetNames,
  useSettings,
} from '@/composables/useApp.ts';
import { sidebarSections } from '@/shell/navigation.ts';
import { openedState, withDialog } from '@/shell/dialogs.ts';

// The sidebar on wide screens (MainLayout puts it in a drawer): + Add task and Search, then the
// presets, saved filters, lists, tags, and Invitations, Trash and Settings.
const lists = useNavigationLists();
const tags = useNavigationTags();
const records = usePresetNames();
const settings = useSettings();

const sections = computed(() =>
  sidebarSections(settings.value, lists.value, tags.value, records.value),
);

// Search opens over the page that's open, as `/` does (shell/dialogs.ts).
const route = useRoute();
const searchTo = computed(() => ({
  path: route.path,
  query: withDialog(route.query, { kind: 'search', text: '' }),
  state: openedState(),
}));
</script>
