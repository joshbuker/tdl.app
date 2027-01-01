<template>
  <nav :aria-label="$t('layout.tabs')">
    <q-tabs no-caps dense align="justify" class="tab-bar">
      <q-route-tab
        v-for="tab in tabs"
        :key="tab.key"
        :to="tab.path === SEARCH_PATH ? searchTo : tab.path"
        :icon="tab.icon"
        :label="tab.labelKey === null ? (tab.label ?? '') : $t(tab.labelKey)"
        :alert="tab.changed ? 'changed' : false"
        v-bind="tab.key === open ? OPEN : {}"
      >
        <!-- Its preset differs from its defaults: a dot, and in words for screen readers. -->
        <span v-if="tab.changed" class="visually-hidden">{{ $t('nav.changed') }}</span>
      </q-route-tab>
      <!-- With no Search tab to mark while search is open, Quasar marks this one, which isn't
           seen, and so none of the others. -->
      <q-route-tab v-if="searching && !hasSearchTab" v-show="false" :to="searchTo" />
    </q-tabs>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useSettings } from '@/composables/useApp.ts';
import { dialogOf, openedState, withDialog } from '@/shell/dialogs.ts';
import {
  openTab,
  presetPageOfRoute,
  SEARCH_PATH,
  tabEntries,
  type PresetNames,
} from '@/shell/navigation.ts';

// The phone's tab bar (MainLayout puts it in the footer): the tabs from the settings, then Browse.
const props = defineProps<{ names: PresetNames }>();
const settings = useSettings();

const tabs = computed(() => tabEntries(settings.value, props.names));

// The Search tab opens search over the page that's open (shell/dialogs.ts).
const route = useRoute();
const searchTo = computed(() => ({
  path: route.path,
  query: withDialog(route.query, { kind: 'search', text: '' }),
  state: openedState(),
}));

// Quasar marks the tab whose page is open. A preset's is marked on its other pages too: Quasar has
// no prop that marks a route tab for another address, so it is given the class and attribute that
// Quasar would give it. While search is open, only Search is marked.
const OPEN = { class: 'q-tab--active', 'aria-selected': 'true' };
const searching = computed(() => dialogOf(route.query).kind === 'search');
const hasSearchTab = computed(() => tabs.value.some((tab) => tab.path === SEARCH_PATH));
const open = computed(() =>
  searching.value ? null : openTab(tabs.value, presetPageOfRoute(route.params)),
);
</script>

<style scoped>
/* Five tabs fit a phone's width: Quasar's tabs are at least 90 px wide, with 16 px padding. */
.tab-bar :deep(.q-tab) {
  min-width: 0;
  padding: 0 4px;
}

/* A tab marked by `OPEN` still has Quasar's class for an unmarked one, which dims it. */
.tab-bar :deep(.q-tab--active) {
  opacity: 1;
}

/* A changed preset's dot, as small as the sidebar's. */
.tab-bar :deep(.q-tab__alert) {
  width: 7px;
  height: 7px;
}
</style>
