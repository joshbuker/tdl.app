<template>
  <q-page padding>
    <h1 class="text-h5">{{ $t('browse.title') }}</h1>
    <nav :aria-label="$t('layout.navigation')">
      <NavigationList :sections="sections" />
    </nav>
  </q-page>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import NavigationList from '@/components/shell/NavigationList.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import { browseSections, navigationLists } from '@/shell/navigation.ts';

// The sidebar as a page, for phones: presets that aren't tabs, saved filters, lists, tags,
// Invitations, Trash, Edit tabs and Settings.
const { state } = useApp();
const device = useDevice();
const settings = useSettings();

const sections = computed(() => {
  const lists =
    device.value === null || state.value.kind !== 'ready'
      ? []
      : navigationLists(device.value.lists, state.value.me.defaultListId);
  return browseSections(settings.value, lists);
});
</script>
