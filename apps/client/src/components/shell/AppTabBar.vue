<template>
  <nav :aria-label="$t('layout.tabs')">
    <q-tabs no-caps dense align="justify" class="tab-bar">
      <q-route-tab
        v-for="tab in tabs"
        :key="tab.key"
        :to="tab.path === SEARCH_PATH ? searchTo : tab.path"
        :icon="tab.icon"
        :label="tab.labelKey === null ? (tab.label ?? '') : $t(tab.labelKey)"
      />
    </q-tabs>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useSettings } from '@/composables/useApp.ts';
import { openedState, withDialog } from '@/shell/dialogs.ts';
import { SEARCH_PATH, tabEntries } from '@/shell/navigation.ts';

// The phone's tab bar (MainLayout puts it in the footer): the tabs from the settings, then Browse.
const props = defineProps<{ lists: ReadonlyMap<string, { title: string }> }>();
const settings = useSettings();

const tabs = computed(() => tabEntries(settings.value, props.lists));

// The Search tab opens search over the page that's open (shell/dialogs.ts).
const route = useRoute();
const searchTo = computed(() => ({
  path: route.path,
  query: withDialog(route.query, { kind: 'search', text: '' }),
  state: openedState(),
}));
</script>

<style scoped>
/* Five tabs fit a phone's width: Quasar's tabs are at least 90 px wide, with 16 px padding. */
.tab-bar :deep(.q-tab) {
  min-width: 0;
  padding: 0 4px;
}
</style>
