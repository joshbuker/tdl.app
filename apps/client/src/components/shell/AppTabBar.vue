<template>
  <nav :aria-label="$t('layout.tabs')">
    <q-tabs no-caps dense align="justify" class="tab-bar text-grey-8" active-color="primary">
      <q-route-tab
        v-for="tab in tabs"
        :key="tab.key"
        :to="tab.path"
        :icon="icon(tab)"
        :label="tab.labelKey === null ? (tab.label ?? '') : $t(tab.labelKey)"
      />
    </q-tabs>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useSettings } from '@/composables/useApp.ts';
import { tabEntries, type SidebarEntry } from '@/shell/navigation.ts';

// The phone's tab bar (MainLayout puts it in the footer): the tabs from the settings, then Browse.
const props = defineProps<{ lists: ReadonlyMap<string, { title: string }> }>();
const settings = useSettings();

const tabs = computed(() => tabEntries(settings.value, props.lists));

const ICONS: Record<string, string> = {
  'presets.inbox': 'inbox',
  'presets.today': 'today',
  'presets.upcoming': 'date_range',
  'presets.shared': 'group',
  'presets.all': 'list',
  'nav.search': 'search',
  'nav.browse': 'menu',
};

function icon(tab: SidebarEntry): string {
  return (tab.labelKey === null ? undefined : ICONS[tab.labelKey]) ?? 'tag';
}
</script>

<style scoped>
/* Five tabs fit a phone's width: Quasar's tabs are at least 90 px wide, with 16 px padding. */
.tab-bar :deep(.q-tab) {
  min-width: 0;
  padding: 0 4px;
}
</style>
