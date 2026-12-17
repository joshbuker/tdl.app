<template>
  <nav :aria-label="$t('layout.tabs')">
    <q-tabs no-caps dense align="justify" class="tab-bar text-grey-8" active-color="primary">
      <q-route-tab
        v-for="tab in tabs"
        :key="tab.key"
        :to="tab.path"
        :icon="tab.icon"
        :label="tab.labelKey === null ? (tab.label ?? '') : $t(tab.labelKey)"
      />
    </q-tabs>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useSettings } from '@/composables/useApp.ts';
import { tabEntries } from '@/shell/navigation.ts';

// The phone's tab bar (MainLayout puts it in the footer): the tabs from the settings, then Browse.
const props = defineProps<{ lists: ReadonlyMap<string, { title: string }> }>();
const settings = useSettings();

const tabs = computed(() => tabEntries(settings.value, props.lists));
</script>

<style scoped>
/* Five tabs fit a phone's width: Quasar's tabs are at least 90 px wide, with 16 px padding. */
.tab-bar :deep(.q-tab) {
  min-width: 0;
  padding: 0 4px;
}
</style>
