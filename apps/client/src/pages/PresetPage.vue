<template>
  <PlaceholderPage v-if="shown.kind === 'placeholder'" v-bind="shown.placeholder" in-preset />
  <ListPage v-else-if="shown.kind === 'list'" :list-id="shown.listId" />
  <q-page v-else-if="shown.kind === 'not-found'" padding>
    <div role="alert">{{ $t('errors.not-found') }}</div>
  </q-page>
  <q-page v-else padding class="flex flex-center">
    <q-spinner size="lg" color="primary" role="progressbar" :aria-label="$t('page.loading')" />
  </q-page>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useApp } from '@/composables/useApp.ts';
import ListPage from '@/pages/ListPage.vue';
import PlaceholderPage from '@/pages/PlaceholderPage.vue';
import { presetContent } from '@/shell/navigation.ts';

// A preset on a page. For now Inbox and each list show the slice's list page, and everything else
// a placeholder.
const props = defineProps<{ presetId: string; page: string }>();
const { state } = useApp();

const shown = computed(() =>
  presetContent(
    props.presetId,
    props.page,
    state.value.kind === 'ready' ? state.value.me.defaultListId : null,
  ),
);
</script>
