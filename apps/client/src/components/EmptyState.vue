<template>
  <div class="column items-center q-pa-lg text-center">
    <q-icon :name="empty.kind === 'nothing' ? 'inbox' : 'filter_alt'" size="xl" />
    <p v-if="empty.kind === 'nothing'" class="q-mt-sm">{{ $t(empty.messageKey) }}</p>
    <template v-else>
      <p class="q-mt-sm" role="status">
        {{ $t('empty.filtered', { count: empty.hiddenCount }, empty.hiddenCount) }}
      </p>
      <q-btn flat no-caps color="primary" :label="$t('empty.reset')" @click="emit('reset')" />
    </template>
  </div>
</template>

<script setup lang="ts">
import type { EmptyView } from '@/display/preset-display.ts';

// Why a page has no tasks: nothing is there (what belongs here), or the show/hide settings hide
// everything (how many, with Reset).
defineProps<{ empty: EmptyView }>();
const emit = defineEmits<{ reset: [] }>();
</script>
