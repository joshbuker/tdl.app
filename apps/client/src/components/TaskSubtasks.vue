<template>
  <section :aria-label="$t('task.subtasks')" class="task-subtasks">
    <!-- A one-line heading with its "+ Add", even when empty, so the order never shifts. -->
    <div class="row items-center no-wrap">
      <h2 class="text-overline muted col q-my-none">{{ heading }}</h2>
      <q-btn
        v-if="view.editable"
        ref="addButton"
        flat
        dense
        no-caps
        color="primary"
        icon="add"
        :label="phone ? $t('task.addAttribute') : $t('task.addSubtask')"
        :aria-label="$t('task.addSubtask')"
        @click="openLine"
      />
    </div>
    <q-list v-if="view.rows.length > 0 || adding" dense>
      <div
        v-for="(row, index) in view.rows"
        :key="row.id"
        :class="dropClass(index)"
        :draggable="view.editable && phone ? 'true' : undefined"
        @dragstart="phone && startDrag($event, row.id)"
        @dragend="endDrag"
        @dragover="overDrop($event, index)"
        @dragleave="dropIndex = null"
        @drop="drop($event, index)"
      >
        <SubtaskRow
          :row="row"
          :editable="view.editable"
          :phone="phone"
          :refused-key="inTrash ? NOT_SAVED_IN_TRASH_KEY : null"
          :writer="() => titleWriter(row.id)"
          :rename="(title: string, basedOn: Id | null) => rename(row.id, title, basedOn)"
          @check="(checked) => check(row, checked)"
          @move="(by) => move(row, index + by)"
          @delete="remove(row)"
          @convert="convert(row)"
          @dragstart="(event) => startDrag(event, row.id)"
          @dragend="endDrag"
        />
      </div>
      <!-- "+ Add subtask": a line at the end; Enter adds it and opens the next. -->
      <q-item v-if="adding" dense class="q-px-none">
        <q-item-section>
          <q-input
            ref="line"
            v-model="newTitle"
            dense
            outlined
            hide-bottom-space
            :aria-label="$t('task.newSubtask')"
            :placeholder="$t('task.newSubtask')"
            :readonly="!view.editable"
            :error="lineError !== null"
            :error-message="lineError === null ? undefined : $t(lineError)"
            @update:model-value="lineError = null"
            @keydown.enter.prevent="addLine"
            @keydown.escape.stop="closeLine"
            @blur="leaveLine"
          />
        </q-item-section>
      </q-item>
    </q-list>
    <div v-if="error !== null" role="alert" class="text-negative text-caption">
      {{ $t(error) }}
    </div>
  </section>
</template>

<script setup lang="ts">
import type { Id, Validated } from '@tdl/domain';
import { QBtn, QInput, useQuasar } from 'quasar';
import { computed, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import SubtaskRow from '@/components/SubtaskRow.vue';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { useSaveBeforeLogOut } from '@/composables/useSaveWhenHidden.ts';
import { useCreateDialog } from '@/composables/useCreateDialog.ts';
import { subtasksView, type SubtaskRow as Row } from '@/display/subtasks-display.ts';
import { NOT_SAVED_IN_TRASH_KEY } from '@/display/task-detail-display.ts';
import { failureKey } from '@/forms/account-forms.ts';
import { notices } from '@/shell/notices.ts';

/**
 * Task detail's checklist (Subtasks spec): the heading with how many are done and "+ Add subtask",
 * the subtasks in order, and the line for adding. Every change is one edit held with an Undo
 * notice. Not `editable`: shown, but nothing can be changed.
 */
const props = defineProps<{
  taskId: Id;
  editable: boolean;
  /** Opens a dialog that goes by the task once its title is saved. */
  whenSaved: (open: (taskId: Id) => void) => Promise<void>;
}>();
const { state } = useApp();
const device = useDevice();
const $q = useQuasar();
const { t } = useI18n();
const createDialog = useCreateDialog();
const phone = computed(() => $q.screen.lt.sm);

const view = computed(() =>
  device.value === null
    ? { heading: null, rows: [], editable: false }
    : subtasksView(device.value, props.taskId, props.editable),
);
// Trashed (maybe on another device while a subtask was being renamed): its subtasks are read-only,
// so a rename typed before then is refused, and says why.
const inTrash = computed(() => device.value?.trash.tasks.has(props.taskId) === true);
const heading = computed(() => {
  const count = view.value.heading;
  if (count === null) return t('task.subtasks');
  return phone.value
    ? t('task.subtasksProgressShort', { ...count })
    : t('task.subtasksProgress', { ...count });
});

const error = ref<string | null>(null);
const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));

/** The operation behind a subtask's title. */
function titleWriter(id: Id): Id | null {
  return ready.value?.replica.writer({ type: 'subtask', id }, 'title') ?? null;
}

async function rename(id: Id, title: string, basedOn: Id | null): Promise<Validated<void>> {
  const current = ready.value;
  if (current === null) return { ok: true, value: undefined };
  return current.undo.edit(notices.subtaskRenamed(title.trim()), (options) =>
    current.replica.setSubtaskField(id, 'title', title, {
      ...options,
      basedOn: { title: basedOn },
    }),
  );
}

async function check(row: Row, checked: boolean): Promise<void> {
  const current = ready.value;
  if (current === null) return;
  error.value = failureKey(
    await current.undo.edit(notices.subtaskChecked(row.title, checked), (options) =>
      current.replica.setSubtaskField(row.id, 'checked', checked, options),
    ),
  );
}

async function move(row: Row, toIndex: number): Promise<void> {
  const current = ready.value;
  if (current === null) return;
  error.value = failureKey(
    await current.undo.edit(notices.subtaskMoved(row.title), (options) =>
      current.replica.moveSubtask(row.id, toIndex, options),
    ),
  );
}

/** Opens the create dialog on the subtask; saving it there converts it (one Undo). */
async function convert(row: Row): Promise<void> {
  await props.whenSaved((taskId) => {
    createDialog.open({ kind: 'fromSubtask', taskId, subtaskId: row.id });
  });
}

async function remove(row: Row): Promise<void> {
  const current = ready.value;
  if (current === null) return;
  error.value = failureKey(
    await current.undo.edit(notices.subtaskDeleted(row.title), (options) =>
      current.replica.removeSubtask(row.id, options),
    ),
  );
}

// The line for adding: it keeps focus from one subtask to the next. Escape, or leaving it empty,
// closes it, and focus goes back to "+ Add subtask".

const adding = ref(false);
const newTitle = ref('');
const lineError = ref<string | null>(null);
const line = ref<QInput | null>(null);
const addButton = ref<QBtn | null>(null);
let inFlight: Promise<boolean> | null = null;

async function openLine(): Promise<void> {
  adding.value = true;
  await nextTick();
  line.value?.focus();
}

async function closeLine(): Promise<void> {
  newTitle.value = '';
  lineError.value = null;
  adding.value = false;
  await nextTick();
  (addButton.value?.$el as HTMLElement | undefined)?.focus();
}

/** Adds the typed subtask; returns whether the line may close (nothing typed, or it was added). */
async function save(): Promise<boolean> {
  // An Enter pressed while the last one saves waits for it, then adds what's typed since.
  while (inFlight !== null) await inFlight;
  const current = ready.value;
  const title = newTitle.value;
  if (current === null || title.trim() === '') return true;
  const run = async (): Promise<boolean> => {
    const result = await current.undo.edit(notices.subtaskAdded(title.trim()), (options) =>
      current.replica.addSubtask(props.taskId, title, options),
    );
    if (!result.ok) {
      // Trashed elsewhere while it was typed: kept, saying why it wasn't added.
      lineError.value = inTrash.value ? NOT_SAVED_IN_TRASH_KEY : failureKey(result);
      return false;
    }
    lineError.value = null;
    // Typing on while it saved stays.
    if (newTitle.value === title) newTitle.value = '';
    return true;
  };
  inFlight = run();
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

async function addLine(): Promise<void> {
  if (newTitle.value.trim() === '') {
    await closeLine();
    return;
  }
  await save();
}

useSaveBeforeLogOut(async () => {
  if (adding.value && !(await save())) throw new Error('subtask-not-added');
});

async function leaveLine(): Promise<void> {
  if (!adding.value) return;
  if (await save()) {
    newTitle.value = '';
    lineError.value = null;
    adding.value = false;
  } else if (!view.value.editable) {
    // Read-only now (in the Trash): the line can't be fixed, so it closes, and the section says
    // what wasn't added.
    error.value = lineError.value;
    newTitle.value = '';
    lineError.value = null;
    adding.value = false;
  }
}

// Dragging, as the sidebar's lists do: dropped on a subtask, the dragged one takes its place.

const dragging = ref<Id | null>(null);
const dropIndex = ref<number | null>(null);

function startDrag(event: DragEvent, id: Id): void {
  if (!view.value.editable) return;
  dragging.value = id;
  if (event.dataTransfer === null) return;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', id);
  // The whole row follows the pointer, not just the handle.
  const row = (event.target as HTMLElement).closest('.subtask');
  if (row !== null) event.dataTransfer.setDragImage(row, 0, 0);
}

function overDrop(event: DragEvent, index: number): void {
  if (dragging.value === null) return;
  event.preventDefault();
  dropIndex.value = index;
}

async function drop(event: DragEvent, index: number): Promise<void> {
  const id = dragging.value;
  endDrag();
  if (id === null) return;
  event.preventDefault();
  const row = view.value.rows.find((r) => r.id === id);
  if (row === undefined || view.value.rows.indexOf(row) === index) return;
  await move(row, index);
}

function endDrag(): void {
  dragging.value = null;
  dropIndex.value = null;
}

/** Where the dragged subtask would go: above the one it's over when moving up, below when down. */
function dropClass(index: number): string | undefined {
  if (dropIndex.value !== index || dragging.value === null) return undefined;
  const from = view.value.rows.findIndex((row) => row.id === dragging.value);
  if (from === index) return undefined;
  return from > index ? 'drop-above' : 'drop-below';
}
</script>

<style scoped>
/* Its full height: the column it's in would otherwise squeeze it. */
.task-subtasks {
  flex: none;
}

.drop-above {
  box-shadow: inset 0 2px 0 var(--q-primary);
}

.drop-below {
  box-shadow: inset 0 -2px 0 var(--q-primary);
}
</style>
