<template>
  <q-page padding>
    <div v-if="task !== null" class="q-gutter-md">
      <q-btn
        v-if="canShare"
        flat
        no-caps
        icon="share"
        :label="$t('task.share')"
        @click="sharing = true"
      />
      <TitleField
        :key="taskId"
        :title="task.title"
        :label="$t('task.title')"
        :readonly="!editable"
        :save="renameTask"
      />
      <q-checkbox
        :model-value="task.completedAt !== null"
        :disable="!editable"
        :label="$t('task.completed')"
        @update:model-value="setCompleted"
      />
      <q-input
        v-model="notes"
        :readonly="!editable"
        type="textarea"
        autogrow
        :label="$t('task.notes')"
        :error="notesError !== null"
        :error-message="notesError === null ? undefined : $t(notesError)"
        @update:model-value="scheduleNotes"
      />
      <div v-if="error !== null" role="alert" class="text-negative">{{ $t(error) }}</div>

      <TaskLinks
        :heading="$t('task.prerequisites')"
        :links="links.prerequisites"
        :editable="editable"
        @remove="removeLink"
      />
      <q-btn
        v-if="editable"
        outline
        color="primary"
        :label="$t('task.addPrerequisite')"
        @click="openAddLink"
      />
      <TaskLinks
        :heading="$t('task.postrequisites')"
        :links="links.postrequisites"
        :editable="editable"
        @remove="removeLink"
      />
      <TaskHistory :rows="history" />

      <AddLinkDialog
        v-model="addingLink"
        :options="options"
        :error="addLinkError"
        @pick="addPrerequisite"
      />
      <ShareDialog v-model="sharing" :target="{ kind: 'task', id: taskId }" @left="goHome" />
    </div>
    <div v-else-if="content === 'not-found'" role="alert">{{ $t('errors.not-found') }}</div>
    <div v-else class="flex flex-center q-pa-lg">
      <q-spinner size="lg" color="primary" role="progressbar" :aria-label="$t('page.loading')" />
    </div>
  </q-page>
</template>

<script setup lang="ts">
import type { Validated } from '@tdl/domain';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router';
import AddLinkDialog from '@/components/AddLinkDialog.vue';
import ShareDialog from '@/components/ShareDialog.vue';
import TaskHistory from '@/components/TaskHistory.vue';
import TaskLinks from '@/components/TaskLinks.vue';
import TitleField from '@/components/TitleField.vue';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { useSaveWhenHidden } from '@/composables/useSaveWhenHidden.ts';
import { canEditTask, hasShareActions, shareView } from '@/display/sharing-display.ts';
import { pageContent } from '@/display/sync-display.ts';
import { historyRows, taskLinks, taskOptions, type TaskOption } from '@/display/task-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { createPendingSave } from '@/forms/pending-save.ts';
import { notices } from '@/shell/notices.ts';
import { playCompletionSound } from '@/shell/sounds.ts';

const props = defineProps<{ taskId: string }>();
const { state, controller } = useApp();

const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));
const device = useDevice();
const task = computed(() => device.value?.tasks.get(props.taskId) ?? null);
const content = computed(() =>
  state.value.kind === 'ready' && device.value !== null
    ? pageContent(task.value !== null, device.value, state.value.me.defaultListId)
    : 'loading',
);
// What the user's role lets them do here.
const editable = computed(
  () =>
    ready.value !== null &&
    device.value !== null &&
    canEditTask(device.value, ready.value.me.userId, props.taskId),
);
const canShare = computed(
  () =>
    ready.value !== null &&
    device.value !== null &&
    hasShareActions(
      shareView(device.value, ready.value.me.userId, { kind: 'task', id: props.taskId }),
    ),
);
const sharing = ref(false);
const router = useRouter();

/** After leaving the task, it is gone from the device: go to the user's own tasks. */
async function goHome(): Promise<void> {
  await router.push('/');
}

const links = computed(() =>
  device.value === null
    ? { prerequisites: [], postrequisites: [] }
    : taskLinks(device.value, props.taskId),
);
const history = computed(() =>
  state.value.kind === 'ready'
    ? historyRows(state.value.replica.history(props.taskId), state.value.me.userId)
    : [],
);

// Notes show what the user types; they follow the task when it changes elsewhere. While a save
// is waiting or being stored, they don't: the task then shows an older value (e.g. "abc" stored
// while the user has typed on to "abcd"), which would undo the newer typing.
const notes = ref('');
const notesError = ref<string | null>(null);
const error = ref<string | null>(null);

/** The translation key of a failed edit's first error, or null if it succeeded. */
function failure(result: Validated<unknown>): string | null {
  return result.ok ? null : errorKey(result.errors[0]?.code ?? 'unknown');
}

/**
 * Renames the task on the page, held with an Undo notice (TitleField saves on Enter or leaving
 * the field). Fixed to the task shown when it was made, so a rename saved as the page switches
 * tasks goes to the task typed in.
 */
const renameTask = computed(() => {
  const taskId = props.taskId;
  return async (title: string): Promise<Validated<void>> => {
    const current = ready.value;
    if (current === null) return { ok: true, value: undefined };
    return current.undo.edit(notices.renamed(title.trim()), (options) =>
      current.replica.setTaskField(taskId, 'title', title, options),
    );
  };
});

// Notes save once typing pauses for a second, with no Undo notice (Undo spec): the text box's
// own undo works while typing. The task is fixed when the user types, so a save still pending
// when they switch tasks goes to the task they typed in.
const pendingNotes = createPendingSave(
  async ({ taskId, value }: { taskId: string; value: string }) => {
    if (ready.value === null || value === device.value?.tasks.get(taskId)?.notes) return;
    notesError.value = failure(await ready.value.replica.setTaskField(taskId, 'notes', value));
  },
  1000,
);

function scheduleNotes(value: string | number | null): void {
  pendingNotes.schedule({ taskId: props.taskId, value: String(value ?? '') });
}

// See notes above: they follow the task, except over typing not yet stored.
const forThisTask = (save: { taskId: string }): boolean => save.taskId === props.taskId;
watch(
  () => task.value?.notes,
  (value) => {
    if (pendingNotes.busy(forThisTask)) return;
    notes.value = value ?? '';
  },
  { immediate: true },
);

/**
 * Saves notes not saved yet, before the page shows another task or goes away, or the tab is
 * hidden, closed or reloaded. TitleField does the same for a typed title.
 */
async function savePending(): Promise<void> {
  await pendingNotes.flush();
}
onBeforeRouteUpdate(savePending);
onBeforeRouteLeave(savePending);
useSaveWhenHidden(savePending);
onBeforeUnmount(() => {
  savePending().catch((error: unknown) => {
    console.error(error);
  });
});

async function setCompleted(done: boolean): Promise<void> {
  const current = ready.value;
  if (current === null || task.value === null) return;
  const { title } = task.value;
  const completedAt = done ? new Date().toISOString() : null;
  const notice = done ? notices.completed(title) : notices.uncompleted(title);
  const result = await current.undo.edit(notice, (options) =>
    current.replica.setTaskField(props.taskId, 'completedAt', completedAt, options),
  );
  error.value = failure(result);
  if (result.ok) playCompletionSound(done, controller.settings());
}

async function removeLink(linkId: string): Promise<void> {
  const current = ready.value;
  if (current === null) return;
  error.value = failure(
    await current.undo.edit(notices.unlinked(), (options) =>
      current.replica.removeLink(linkId, options),
    ),
  );
}

const addingLink = ref(false);
const addLinkError = ref<string | null>(null);

function openAddLink(): void {
  addLinkError.value = null;
  addingLink.value = true;
}

function options(search: string): TaskOption[] {
  return device.value === null ? [] : taskOptions(device.value, props.taskId, search);
}

async function addPrerequisite(prerequisiteId: string): Promise<void> {
  const current = ready.value;
  if (current === null) return;
  const result = await current.undo.edit(notices.linked(), (options) =>
    current.replica.addLink(prerequisiteId, props.taskId, 'hard', '', options),
  );
  if (!result.ok) {
    addLinkError.value = errorKey(result.rejection.code);
    return;
  }
  addingLink.value = false;
}
</script>
