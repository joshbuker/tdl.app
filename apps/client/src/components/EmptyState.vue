<template>
  <div class="column items-center q-pa-lg text-center">
    <q-icon :name="empty.kind === 'nothing' ? 'inbox' : 'filter_alt'" size="xl" />
    <template v-if="empty.kind === 'nothing'">
      <!-- Takes focus where there is no button to. -->
      <p ref="message" tabindex="-1" class="q-mt-sm">{{ $t(empty.messageKey) }}</p>
      <q-btn
        v-if="canAdd"
        ref="add"
        flat
        no-caps
        color="primary"
        icon="add"
        :label="$t('nav.addTask')"
        @click="emit('add')"
      />
    </template>
    <template v-else>
      <p class="q-mt-sm" role="status">
        {{ $t('empty.filtered', { count: empty.hiddenCount }, empty.hiddenCount) }}
      </p>
      <q-btn
        ref="show"
        flat
        no-caps
        color="primary"
        :label="$t('empty.show')"
        @click="emit('show')"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import type { QBtn } from 'quasar';
import { ref } from 'vue';
import type { EmptyView } from '@/display/preset-display.ts';

// Why a page has no tasks: nothing is there (what belongs here, with + Add task when the user can
// add tasks here), or the filters or show/hide settings hide everything (how many, with Show
// them).
defineProps<{ empty: EmptyView; canAdd?: boolean }>();
const emit = defineEmits<{ show: []; add: [] }>();
const show = ref<QBtn | null>(null);
const add = ref<QBtn | null>(null);
const message = ref<HTMLElement | null>(null);

/** Focuses its button, Show them or + Add task, or its message where it has none. */
function focus(): void {
  const button = (show.value ?? add.value)?.$el as HTMLElement | undefined;
  (button ?? message.value)?.focus();
}
defineExpose({ focus });
</script>
