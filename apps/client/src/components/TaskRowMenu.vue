<template>
  <div>
    <q-btn
      v-if="!phone"
      ref="button"
      flat
      round
      dense
      icon="more_vert"
      :aria-label="$t('list.moreFor', { title })"
      aria-haspopup="menu"
      :aria-expanded="shown ? 'true' : 'false'"
      @click="toggle"
    />
    <!-- Made when first opened: one for each row would slow a long list. -->
    <component
      :is="phone ? QDialog : QMenu"
      v-if="opened"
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
  </div>
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import { QDialog, QMenu, useQuasar, type QBtn, type QList } from 'quasar';
import { computed, ref, watch } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { useCompleteTask } from '@/composables/useCompleteTask.ts';
import { useMenuRows } from '@/composables/useMenuRows.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { useTaskActions } from '@/composables/useTaskActions.ts';
import { rowActions, type RowAction } from '@/display/row-actions.ts';

// The menu of a task's row (List view spec): a ⋮ with a menu, and on phones, where the row opens it
// (`open`), a sheet named after the task, with nothing in the row. `to` is the task's own address.
const props = defineProps<{ taskId: Id; title: string; to: RouteLocationRaw }>();
const emit = defineEmits<{
  /** What was chosen may take the row away, and the focus in it. */
  leaving: [];
}>();

const LABELS: Record<RowAction, string> = {
  open: 'task.open',
  skip: 'task.skipOccurrence',
  completeForever: 'task.completeForever',
  delete: 'task.delete',
};

const { state } = useApp();
const device = useDevice();
const $q = useQuasar();
const showNotice = useNotices();
const phone = computed(() => $q.screen.lt.sm);

const shown = ref(false);
const opened = ref(false);
/** What it offers, worked out as it opens: it mustn't change as the menu fades out. */
const actions = ref<RowAction[]>([]);
const button = ref<QBtn | null>(null);
const target = ref<HTMLElement | undefined>(undefined);
const list = ref<QList | null>(null);
const { reachable, onKeydown } = useMenuRows(
  () => list.value?.$el as HTMLElement | undefined,
  () => actions.value.length,
);

/** Opens it, if it isn't open yet. `returnTo` gets focus back when it closes: by default, what has it. */
function open(returnTo?: HTMLElement): void {
  if (shown.value || state.value.kind !== 'ready' || device.value === null) return;
  actions.value = rowActions(device.value, state.value.me.userId, props.taskId);
  reachable.value = 0;
  target.value = button.value?.$el as HTMLElement | undefined;
  // Quasar gives focus back to what had it as the menu opened.
  returnTo?.focus({ preventScroll: true });
  opened.value = true;
  shown.value = true;
}
defineExpose({ open });

/** The ⋮ was pressed. */
function toggle(): void {
  if (shown.value) {
    shown.value = false;
    return;
  }
  // Safari gives a button no focus when it's pressed.
  open(button.value?.$el as HTMLElement | undefined);
}

// Why a task couldn't be skipped or completed: a notice, as the row has no room to say it.
const error = ref<string | null>(null);
watch(error, (key) => {
  if (key === null) return;
  showNotice.error({ key });
  error.value = null;
});
const taskActions = useTaskActions(useCompleteTask(error));

function choose(action: RowAction): void {
  // Closed here, not by `v-close-popup`, which waits: the row must have focus back before the task's
  // dialog opens, as that gives it back in turn.
  shown.value = false;
  if (action === 'open') return;
  emit('leaving');
  void taskActions.run(action, props.taskId);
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
