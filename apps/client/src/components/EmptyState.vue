<template>
  <div class="column items-center q-pa-lg text-center">
    <q-icon :name="empty.kind === 'nothing' ? 'inbox' : 'filter_alt'" size="xl" />
    <p v-if="empty.kind === 'nothing'" class="q-mt-sm">{{ $t(empty.messageKey) }}</p>
    <template v-else>
      <p class="q-mt-sm" role="status">
        {{ $t('empty.filtered', { count: empty.hiddenCount }, empty.hiddenCount) }}
      </p>
      <q-btn
        ref="reset"
        flat
        no-caps
        color="primary"
        :label="$t('empty.reset')"
        @click="emit('reset')"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import type { QBtn } from 'quasar';
import { ref } from 'vue';
import type { EmptyView } from '@/display/preset-display.ts';

// Why a page has no tasks: nothing is there (what belongs here), or the show/hide settings hide
// everything (how many, with Reset).
defineProps<{ empty: EmptyView }>();
const emit = defineEmits<{ reset: [] }>();
const reset = ref<QBtn | null>(null);

/** Focuses Reset, when there is one. */
function focus(): void {
  (reset.value?.$el as HTMLElement | undefined)?.focus();
}
defineExpose({ focus });
</script>
