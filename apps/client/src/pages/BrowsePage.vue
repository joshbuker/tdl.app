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
import {
  useNavigationLists,
  useNavigationTags,
  usePresetNames,
  useSettings,
} from '@/composables/useApp.ts';
import { browseSections } from '@/shell/navigation.ts';

// The sidebar as a page, for phones: presets that aren't tabs, saved filters, lists, tags,
// Invitations, Trash, Edit tabs and Settings.
const lists = useNavigationLists();
const tags = useNavigationTags();
const records = usePresetNames();
const settings = useSettings();

const sections = computed(() =>
  browseSections(settings.value, lists.value, tags.value, records.value),
);
</script>
