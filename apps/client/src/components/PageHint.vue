<template>
  <div v-if="!dismissed" role="note" class="page-hint row no-wrap items-center">
    <q-icon name="lightbulb_outline" size="20px" class="muted" aria-hidden="true" />
    <div class="col">{{ text }}</div>
    <q-btn flat no-caps dense color="primary" :label="$t('notices.dismiss')" @click="dismiss" />
  </div>
</template>

<script setup lang="ts">
import type { Page } from '@tdl/domain';
import { computed, nextTick } from 'vue';
import { useApp, usePageMemory } from '@/composables/useApp.ts';

// A tip above a page, which the user can dismiss: the device remembers that, once for every preset.
const props = defineProps<{ page: Page; text: string }>();
const emit = defineEmits<{
  /** It has gone, and the focus that its button had. */
  dismissed: [];
}>();
const { controller } = useApp();
const memory = usePageMemory();
const dismissed = computed(() => memory.value.dismissedHints.includes(props.page));

async function dismiss(): Promise<void> {
  // It shows at once; a failure to store it is the app core's to report.
  void controller.dismissHint(props.page);
  await nextTick();
  emit('dismissed');
}
</script>

<style scoped>
.page-hint {
  gap: 12px;
  margin: 12px 16px;
  padding: 8px 8px 8px 12px;
  border: 1px solid rgb(128 128 128 / 40%);
  border-radius: 6px;
}

@media (max-width: 599.98px) {
  .page-hint .q-btn {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
