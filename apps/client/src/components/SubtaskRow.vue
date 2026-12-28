<template>
  <q-item dense class="q-px-none subtask" :data-subtask-id="row.id">
    <!-- Desktop: the handle drags the row (phones drag the whole row, from a long press). -->
    <q-item-section
      v-if="editable && !phone"
      side
      class="drag-handle q-pr-none"
      data-drag-handle
      draggable="true"
      :title="$t('task.dragSubtask')"
      @dragstart="emit('dragstart', $event)"
      @dragend="emit('dragend')"
    >
      <q-icon name="drag_indicator" size="20px" aria-hidden="true" />
    </q-item-section>
    <q-item-section side class="q-pr-sm">
      <!-- Named by its title, so it's announced as "Toothbrush, checked". -->
      <!-- At least 24 px to tap (WCAG 2.2), beside the handle rather than over it. -->
      <q-checkbox
        dense
        class="subtask-check"
        :model-value="row.checked"
        :color="row.checked ? 'grey' : 'primary'"
        :disable="!editable"
        :aria-label="row.title"
        @update:model-value="(checked: boolean) => emit('check', checked)"
      />
    </q-item-section>
    <q-item-section>
      <q-input
        :model-value="edit.typed"
        dense
        borderless
        hide-bottom-space
        :readonly="!editable"
        :aria-label="$t('task.subtaskTitle')"
        :input-class="{ 'text-strike text-grey': row.checked }"
        :error="edit.error !== null"
        :error-message="edit.error === null ? undefined : $t(refusedKey ?? edit.error)"
        @update:model-value="(value) => edit.type(String(value ?? ''))"
        @keydown.enter.prevent="commit"
        @keydown.escape.stop="edit.cancel()"
        @blur="blur"
      />
    </q-item-section>
    <q-item-section v-if="editable" side>
      <q-btn
        flat
        round
        dense
        icon="more_vert"
        :aria-label="$t('task.subtaskMenu', { title: row.title })"
        aria-haspopup="menu"
      >
        <q-menu>
          <q-list dense style="min-width: 160px">
            <q-item v-close-popup clickable role="menuitem" @click="emit('convert')">
              <q-item-section side><q-icon name="task_alt" /></q-item-section>
              <q-item-section>{{ $t('task.convertSubtask') }}</q-item-section>
            </q-item>
            <q-item
              v-close-popup
              clickable
              role="menuitem"
              :disable="!row.canMoveUp"
              @click="emit('move', -1)"
            >
              <q-item-section side><q-icon name="arrow_upward" /></q-item-section>
              <q-item-section>{{ $t('task.moveUp') }}</q-item-section>
            </q-item>
            <q-item
              v-close-popup
              clickable
              role="menuitem"
              :disable="!row.canMoveDown"
              @click="emit('move', 1)"
            >
              <q-item-section side><q-icon name="arrow_downward" /></q-item-section>
              <q-item-section>{{ $t('task.moveDown') }}</q-item-section>
            </q-item>
            <q-separator />
            <q-item v-close-popup clickable role="menuitem" @click="emit('delete')">
              <q-item-section side><q-icon name="delete" /></q-item-section>
              <q-item-section>{{ $t('task.delete') }}</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </q-btn>
    </q-item-section>
  </q-item>
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import { onBeforeUnmount, reactive, watch } from 'vue';
import { useSaveWhenHidden } from '@/composables/useSaveWhenHidden.ts';
import type { SubtaskRow } from '@/display/subtasks-display.ts';
import { TitleEdit, type SaveTitle } from '@/forms/title-edit.ts';

/**
 * One subtask in task detail's checklist: its drag handle (desktop), checkbox, title edited in
 * place (Enter or leaving saves, Escape cancels, as TitleField does for tasks) and ⋮ menu. Not
 * editable: the checkbox is disabled and the title read-only, with no handle or menu.
 */
const props = defineProps<{
  row: SubtaskRow;
  editable: boolean;
  phone: boolean;
  /** What a refused rename says instead of its error code's message: why it's read-only now. */
  refusedKey?: string | null;
  /** The operation behind the stored title now. */
  writer: () => Id | null;
  rename: SaveTitle;
}>();
const emit = defineEmits<{
  check: [checked: boolean];
  move: [by: -1 | 1];
  delete: [];
  convert: [];
  dragstart: [event: DragEvent];
  dragend: [];
}>();

const edit = reactive(new TitleEdit(props.row.title, () => props.writer()));
watch(
  () => props.row.title,
  (title) => {
    edit.follow(title);
  },
);

// Typing from before the task turned read-only (trashed elsewhere) still saves (TitleEdit), so
// the refusal shows rather than the typing going silently.
const commit = (): Promise<void> => edit.commit(props.rename);
const blur = (): Promise<void> => edit.blur(props.rename);

useSaveWhenHidden(() => edit.commitOrFail(props.rename));
onBeforeUnmount(() => {
  commit().catch((failure: unknown) => {
    console.error(failure);
  });
});
</script>

<style scoped>
.drag-handle {
  cursor: grab;
  min-width: 24px;
  color: rgba(128, 128, 128, 0.9);
}

.subtask-check {
  min-width: 24px;
  min-height: 24px;
  justify-content: center;
}

.subtask :deep(.q-field__control),
.subtask :deep(.q-field__native) {
  min-height: 32px;
  height: 32px;
}
</style>
