<template>
  <component
    :is="phone ? QDialog : QMenu"
    v-model="shown"
    v-bind="
      phone
        ? { position: 'bottom', 'aria-label': title }
        : { target, noParentEvent: true, anchor: 'bottom right', self: 'top right' }
    "
  >
    <q-card :class="phone ? 'full-width' : 'popover'" flat>
      <!-- The sheet is named after the task already. -->
      <q-card-section v-if="phone" class="sheet-title text-caption muted" aria-hidden="true">
        {{ title }}
      </q-card-section>
      <!-- One stop for Tab: the arrow keys move through them. -->
      <q-list ref="list" :dense="!phone" role="menu" :aria-label="title" @keydown="onKeydown">
        <!-- Open isn't marked as the open page, which it is but for the task in its address. -->
        <q-item
          v-for="(action, index) in actions"
          :key="action"
          clickable
          role="menuitem"
          :data-row="index"
          :data-autofocus="index === 0 ? '' : undefined"
          :tabindex="index === reachable ? 0 : -1"
          :active="false"
          :to="action === 'open' ? to : undefined"
          :class="{ 'text-negative': action === 'delete' }"
          @click="choose(action)"
        >
          <q-item-section>{{ $t(LABELS[action]) }}</q-item-section>
        </q-item>
      </q-list>
    </q-card>
  </component>
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import { QDialog, QMenu, type QList } from 'quasar';
import { nextTick, ref, watch } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { useCompleteTask } from '@/composables/useCompleteTask.ts';
import { useMenuRows } from '@/composables/useMenuRows.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { useTaskActions } from '@/composables/useTaskActions.ts';
import { rowActions, type RowAction } from '@/display/row-actions.ts';

// What TaskRowMenu opens: the menu at `target`, its ⋮, or on phones the sheet; and what its items do.
const props = defineProps<{
  phone: boolean;
  target: HTMLElement | undefined;
  taskId: Id;
  title: string;
  to: RouteLocationRaw;
}>();
const shown = defineModel<boolean>({ required: true });
const emit = defineEmits<{ leaving: []; settled: [] }>();

const LABELS: Record<RowAction, string> = {
  open: 'task.open',
  skip: 'task.skipOccurrence',
  completeForever: 'task.completeForever',
  delete: 'task.delete',
};

const { state } = useApp();
const device = useDevice();
const showNotice = useNotices();

/** What it offers, worked out as it opens: it mustn't change as the menu fades out. */
const actions = ref<RowAction[]>([]);
/** What had focus as it opened. */
let returnTo: HTMLElement | null = null;
const list = ref<QList | null>(null);
const { reachable, onKeydown } = useMenuRows(
  () => list.value?.$el as HTMLElement | undefined,
  () => actions.value.length,
);
watch(
  shown,
  (opens) => {
    if (!opens || state.value.kind !== 'ready' || device.value === null) return;
    returnTo = document.activeElement as HTMLElement | null;
    actions.value = rowActions(device.value, state.value.me.userId, props.taskId);
    reachable.value = 0;
  },
  { immediate: true },
);

// Why a task couldn't be skipped or completed: a notice, as the row has no room to say it.
const error = ref<string | null>(null);
watch(error, (key) => {
  if (key === null) return;
  showNotice.error({ key });
  error.value = null;
});
const taskActions = useTaskActions(useCompleteTask(error));

async function choose(action: RowAction): Promise<void> {
  // Closed here, not by `v-close-popup`, which waits: the row must have focus back before the task's
  // dialog opens, as that gives it back in turn.
  shown.value = false;
  if (action !== 'open') emit('leaving');
  // Once it has begun to close, and no longer keeps focus to itself. Quasar would wait for a menu
  // that hasn't faded in yet.
  await nextTick();
  returnTo?.focus({ preventScroll: true });
  if (action === 'open') return;
  try {
    await taskActions.run(action, props.taskId);
    await nextTick();
  } finally {
    emit('settled');
  }
}
</script>

<style scoped>
.popover {
  min-width: 210px;
}

.sheet-title {
  padding-bottom: 4px;
  overflow-wrap: anywhere;
}
</style>
