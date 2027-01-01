<template>
  <!-- Task detail over the page the user was on, full screen on phones (Edit a task spec). The
  task lives in the address (shell/dialogs.ts), so changing the route mustn't dismiss it. -->
  <q-dialog
    data-back-layer="task"
    :model-value="open"
    :maximized="phone"
    no-route-dismiss
    :aria-label="$t('task.dialog')"
    @update:model-value="(value: boolean) => !value && void close()"
    @hide="hidden"
  >
    <q-card class="task-detail column no-wrap" :class="{ phone }">
      <q-bar class="task-detail-bar q-gutter-x-xs">
        <q-btn
          v-if="back !== null"
          flat
          dense
          no-caps
          icon="chevron_left"
          :label="phone ? (backTitle ?? $t('task.back')) : backLabel"
          :aria-label="backLabel"
          class="ellipsis back-button"
          @click="router.back()"
        />
        <q-space />
        <template v-if="view !== null">
          <q-btn
            v-if="view.canShare"
            flat
            dense
            no-caps
            icon="share"
            :label="phone ? undefined : $t('task.share')"
            :aria-label="$t('task.share')"
            @click="sharing = true"
          />
          <q-btn
            v-if="!phone"
            flat
            dense
            no-caps
            icon="link"
            :label="$t('task.copyLink')"
            @click="copyLink"
          />
          <q-btn
            v-if="!view.inTrash"
            flat
            dense
            no-caps
            icon="account_tree"
            :label="phone ? undefined : $t('task.showInGraph')"
            :aria-label="$t('task.showInGraph')"
            :to="placeholderPath('showInGraph')"
          />
          <!-- Not when it would be empty: wide screens with nothing to delete or repeat (a viewer, the Trash). -->
          <q-btn
            v-if="phone || view.canDelete || repeatingActions"
            flat
            dense
            icon="more_horiz"
            :aria-label="$t('task.more')"
            aria-haspopup="menu"
          >
            <q-menu>
              <q-list dense style="min-width: 160px">
                <q-item v-if="phone" v-close-popup clickable role="menuitem" @click="copyLink">
                  <q-item-section side><q-icon name="link" /></q-item-section>
                  <q-item-section>{{ $t('task.copyLink') }}</q-item-section>
                </q-item>
                <!-- A repeating task: its current occurrence goes by, or it is done for good. -->
                <q-item
                  v-if="repeatingActions"
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="skipOccurrence"
                >
                  <q-item-section side><q-icon name="skip_next" /></q-item-section>
                  <q-item-section>{{ $t('task.skipOccurrence') }}</q-item-section>
                </q-item>
                <q-item
                  v-if="repeatingActions"
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="completeForGood"
                >
                  <q-item-section side><q-icon name="done_all" /></q-item-section>
                  <q-item-section>{{ $t('task.completeForever') }}</q-item-section>
                </q-item>
                <!-- To the Trash, without asking: the notice offers Undo. -->
                <q-item
                  v-if="view.canDelete"
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="deleteShownTask"
                >
                  <q-item-section side><q-icon name="delete" /></q-item-section>
                  <q-item-section>{{ $t('task.delete') }}</q-item-section>
                </q-item>
                <!-- Phones: a trashed task's Delete permanently (its notice has Restore). -->
                <q-item
                  v-if="phone && view.trash?.deletable"
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="trashNotice?.askDelete()"
                >
                  <q-item-section side><q-icon name="delete_forever" /></q-item-section>
                  <q-item-section>{{ $t('trash.deletePermanently') }}</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
        </template>
        <q-btn
          ref="closeButton"
          flat
          dense
          icon="close"
          :aria-label="$t('task.close')"
          @click="close"
        />
      </q-bar>

      <div v-if="view !== null" class="task-detail-body col row no-wrap">
        <div class="task-detail-main col column no-wrap q-gutter-y-sm">
          <!-- In the Trash: read-only, with Restore (Delete a task spec). -->
          <TrashNotice
            v-if="view.trash !== null"
            ref="trashNotice"
            :trash="view.trash"
            :phone="phone"
            @restore="restoreTask"
            @delete-permanently="deletePermanently"
          />
          <div class="row items-start no-wrap">
            <!-- Round, as in the wireframes. None in the Trash, as in the Trash wireframe. -->
            <q-checkbox
              v-if="!view.inTrash"
              checked-icon="check_circle"
              unchecked-icon="radio_button_unchecked"
              :model-value="view.done"
              :disable="!view.editable"
              :aria-label="$t('task.completed')"
              class="q-mt-sm"
              @update:model-value="setDone"
            />
            <TitleField
              :key="view.id"
              class="col"
              :task-id="view.id"
              :title="view.title"
              :label="$t('task.title')"
              :readonly="!view.editable"
              :people="people"
              :saves="titleSaves"
            />
          </div>
          <IdealAfterHint
            v-if="view.idealAfter !== null"
            :hint="view.idealAfter"
            class="ideal-after"
          />
          <!-- Its open prerequisites and how far all of them have got (Edit a task spec). -->
          <div
            v-if="view.progress !== null || view.openPrerequisites > 0"
            class="row items-center q-gutter-x-sm text-caption muted progress-line"
            :class="{ 'no-checkbox': view.inTrash }"
          >
            <TaskBadges :open-prerequisites="view.openPrerequisites" />
            <span v-if="view.progress !== null">{{
              $t('task.progress', { ...view.progress })
            }}</span>
          </div>

          <!-- Phones: the attributes as chips under the title. The list, the tags, and the dates that are set; "+ Add" offers the unset dates. -->
          <div v-if="phone" class="row q-gutter-xs">
            <q-chip
              v-if="view.list !== null"
              :clickable="view.moveTo.length > 0"
              :style="{ background: view.list.color, color: view.list.textColor }"
              :icon="view.list.icon"
              :label="view.list.title"
              :aria-label="`${$t('task.list')}: ${view.list.title}`"
              @click="view.moveTo.length > 0 && (picking = true)"
            />
            <TaskTags
              ref="tagsSection"
              :tags="view.tags"
              :editable="view.editable"
              phone
              @open="openTags"
            />
            <TaskDates
              ref="datesSection"
              :dates="view.dates"
              :editable="view.editable"
              phone
              :link-to="linkTo"
              :when-saved="openOnTask"
              :writer="dateWriter"
              :save="changeDate"
            />
          </div>

          <!-- Notes: markdown shown formatted, edited as text (useNotesEditing). -->
          <q-input
            v-if="showEditor"
            ref="notesEditor"
            :model-value="notes"
            type="textarea"
            autogrow
            outlined
            :label="$t('task.notes')"
            :error="notesError !== null"
            :error-message="notesError === null ? undefined : $t(notesError)"
            @update:model-value="typeNotes"
            @focus="notesFocused"
            @blur="notesBlurred"
          />
          <div
            v-else
            role="group"
            :aria-label="$t('task.notes')"
            class="notes-view"
            :class="{ editable: view.editable }"
            @click="view.editable && editNotesFromClick($event)"
          >
            <div class="row items-center no-wrap">
              <span class="col text-caption muted">{{ $t('task.notes') }}</span>
              <q-btn
                v-if="view.editable"
                flat
                round
                dense
                size="sm"
                icon="edit"
                :aria-label="$t('task.editNotes')"
                class="edit-notes"
                @click="editNotes"
              />
            </div>
            <NoteText :key="view.id" :text="notes" />
            <div v-if="notesError !== null" role="alert" class="text-negative text-caption">
              {{ $t(notesError) }}
            </div>
          </div>
          <div v-if="error !== null" role="alert" class="text-negative">{{ $t(error) }}</div>

          <!-- The order of the wireframes: notes, subtasks, prerequisites, postrequisites. -->
          <TaskSubtasks
            :key="view.id"
            :task-id="view.id"
            :editable="view.editable"
            :when-saved="openOnTask"
          />
          <q-banner
            v-if="view.repeatsWithLinks && view.editable"
            dense
            rounded
            class="bg-warning text-dark repeats-with-links"
            role="status"
          >
            <q-icon name="repeat" size="20px" class="q-mr-xs" aria-hidden="true" />
            {{ $t('task.repeatsWithLinks') }}
            <template #action>
              <q-btn
                v-if="view.canRemoveLinks"
                flat
                no-caps
                :label="$t('task.removeLinks')"
                @click="removeTaskLinks"
              />
              <q-btn flat no-caps :label="$t('task.stopRepeating')" @click="stopRepeatingTask" />
            </template>
          </q-banner>
          <TaskLinks
            :heading="$t('task.prerequisites')"
            :add-label="$t('task.addPrerequisite')"
            :links="view.prerequisites"
            :can-add="view.canAddLinks"
            :link-to="linkTo"
            @add="addLink('prerequisite')"
            @unlink="removeLink"
            @set-kind="setLinkKind"
            @edit-reason="openEditReason"
          />
          <TaskLinks
            :heading="$t('task.postrequisites')"
            :add-label="$t('task.addPostrequisite')"
            :links="view.postrequisites"
            :can-add="view.canAddLinks"
            :link-to="linkTo"
            @add="addLink('postrequisite')"
            @unlink="removeLink"
            @set-kind="setLinkKind"
            @edit-reason="openEditReason"
          />

          <!-- A placeholder until its plan: comments (18). -->
          <section :aria-label="$t('task.comments')" class="row items-center no-wrap">
            <h2 class="text-overline muted col q-my-none">{{ $t('task.comments') }}</h2>
            <q-btn
              v-if="!view.inTrash"
              flat
              dense
              no-caps
              color="primary"
              icon="add"
              :label="$t('task.addComment')"
              :to="placeholderPath('comments')"
            />
          </section>
          <TaskActivity :key="view.id" :task-id="view.id" />
        </div>

        <!-- Wide screens: the attributes on the right. The list, the tags and the Dates. -->
        <div v-if="!phone" class="task-detail-side">
          <h2 class="text-overline muted q-my-none">{{ $t('task.organize') }}</h2>
          <div class="row items-center no-wrap attribute">
            <span class="col muted">{{ $t('task.list') }}</span>
            <q-btn
              v-if="view.list !== null"
              flat
              dense
              no-caps
              :disable="view.moveTo.length === 0"
              :aria-label="`${$t('task.list')}: ${view.list.title}`"
            >
              <q-icon :name="view.list.icon" :style="{ color: view.list.color }" size="18px" />
              <span class="q-ml-xs text-weight-medium ellipsis">{{ view.list.title }}</span>
              <q-menu v-if="view.moveTo.length > 0">
                <q-list dense style="min-width: 200px" :aria-label="$t('task.moveTo')">
                  <ListPickerItems :lists="view.moveTo" menu @pick="moveTo" />
                </q-list>
              </q-menu>
            </q-btn>
          </div>
          <TaskTags
            ref="tagsSection"
            :tags="view.tags"
            :editable="view.editable"
            :phone="false"
            @open="openTags"
          />
          <div class="q-mt-md">
            <TaskDates
              ref="datesSection"
              :dates="view.dates"
              :editable="view.editable"
              :phone="false"
              :link-to="linkTo"
              :when-saved="openOnTask"
              :writer="dateWriter"
              :save="changeDate"
            />
          </div>
        </div>
      </div>
      <div v-else-if="content === 'not-found'" role="alert" class="q-pa-md">
        {{ $t('errors.not-found') }}
      </div>
      <div v-else class="flex flex-center q-pa-lg">
        <q-spinner size="lg" color="primary" role="progressbar" :aria-label="$t('page.loading')" />
      </div>
    </q-card>

    <!-- Phones: the list picker in a sheet from the bottom. -->
    <q-dialog v-model="picking" position="bottom" :aria-label="$t('task.moveTo')">
      <q-card v-if="view !== null" class="full-width">
        <q-card-section class="text-subtitle1">{{ $t('task.moveTo') }}</q-card-section>
        <q-list>
          <ListPickerItems :lists="view.moveTo" @pick="moveTo" />
        </q-list>
      </q-card>
    </q-dialog>

    <TagPicker ref="tagPicker" align="right" @hidden="tagsHidden" />

    <EditReasonDialog
      v-model="editingReason"
      :title="reasonLink?.title ?? ''"
      :initial="reasonLink?.reason ?? ''"
      :error="reasonError"
      :saving="savingReason"
      @save="saveReason"
    />
    <CompleteBlockedDialog
      v-model="warningOpen"
      :warning="warning"
      :error="warningError"
      :choosing="choosing"
      @choose="choose"
    />
    <ShareDialog
      v-if="shownTaskId !== null"
      v-model="sharing"
      :target="{ kind: 'task', id: shownTaskId }"
      @left="goHome"
    />
  </q-dialog>
</template>

<script setup lang="ts">
import type { Id, Person } from '@tdl/domain';
import { listTrashMark } from '@tdl/sync';
import { useQuasar, type QBtn } from 'quasar';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import CompleteBlockedDialog from '@/components/CompleteBlockedDialog.vue';
import EditReasonDialog from '@/components/EditReasonDialog.vue';
import IdealAfterHint from '@/components/IdealAfterHint.vue';
import ListPickerItems from '@/components/ListPickerItems.vue';
import NoteText from '@/components/NoteText.vue';
import ShareDialog from '@/components/ShareDialog.vue';
import TagPicker from '@/components/TagPicker.vue';
import TaskActivity from '@/components/TaskActivity.vue';
import TaskDates from '@/components/TaskDates.vue';
import TaskBadges from '@/components/TaskBadges.vue';
import TaskLinks from '@/components/TaskLinks.vue';
import TaskSubtasks from '@/components/TaskSubtasks.vue';
import TaskTags from '@/components/TaskTags.vue';
import TitleField from '@/components/TitleField.vue';
import TrashNotice from '@/components/TrashNotice.vue';
import { useApp, useDevice, usePeople, useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import { useCompleteTask } from '@/composables/useCompleteTask.ts';
import { useCopy } from '@/composables/useCopy.ts';
import { useDateEditing } from '@/composables/useDateEditing.ts';
import { useLinkEditing } from '@/composables/useLinkEditing.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { useNotesEditing } from '@/composables/useNotesEditing.ts';
import { taskDetailHidden, taskDetailRequest } from '@/composables/useShellRequests.ts';
import { useSaveWhenHidden } from '@/composables/useSaveWhenHidden.ts';
import { useTagEditing } from '@/composables/useTagEditing.ts';
import { useTaskActions } from '@/composables/useTaskActions.ts';
import { useTaskDialogHistory } from '@/composables/useTaskDialogHistory.ts';
import type { LinkSide } from '@/display/create-display.ts';
import { pageContent } from '@/display/sync-display.ts';
import { taskDetailView, type DetailList } from '@/display/task-detail-display.ts';
import { errorKey, failureKey } from '@/forms/account-forms.ts';
import { EditBase } from '@/forms/edit-base.ts';
import { createPendingSave } from '@/forms/pending-save.ts';
import { TitleSaves } from '@/forms/title-saves.ts';
import { dialogOf, taskLinkUrl, taskShownOf } from '@/shell/dialogs.ts';
import { homePath } from '@/shell/navigation.ts';
import { errorNoticeOf, notices } from '@/shell/notices.ts';
import { placeholderPath } from '@/shell/placeholders.ts';

// Task detail, mounted once in the layout and opened by `?task=<id>` over any page (see
// shell/dialogs.ts for the history it keeps). Choosing a linked task opens it in place, one
// history entry deeper; Back goes back one entry, and Close leaves every entry of the dialog.
const { state, controller, serverUrl } = useApp();
const device = useDevice();
const settings = useSettings();
const route = useRoute();
const router = useRouter();
const $q = useQuasar();
const { t } = useI18n();
const phone = computed(() => $q.screen.lt.sm);
const showNotice = useNotices();
const copyText = useCopy();

const dialog = computed(() => dialogOf(route.query));
// Open for `?task=`, and under search opened over it (the palette, with the task's commands).
const open = computed(() => taskShownOf(dialog.value) !== null);
// The task shown: it stays while the dialog closes, so the content doesn't change as it fades.
const shownTaskId = ref<Id | null>(null);
watch(
  dialog,
  (current) => {
    const taskId = taskShownOf(current);
    if (taskId !== null) shownTaskId.value = taskId;
  },
  { immediate: true },
);

const { back, linkTo, close: closeDialog } = useTaskDialogHistory(router, route);
/** Back's task title, when the task it returns to is on the device. */
const backTitle = computed(() => {
  const taskId = back.value?.taskId;
  return taskId == null ? null : (device.value?.tasks.get(taskId)?.title ?? null);
});
const backLabel = computed(() =>
  backTitle.value === null ? t('task.back') : t('task.backTo', { title: backTitle.value }),
);

const person = usePeople();
// The names of the people who own the user's shared lists, asked for once.
const ownerIds = computed(() => {
  const current = state.value.kind === 'ready' ? state.value.me.userId : null;
  const ids = new Set<Id>();
  const trash = device.value?.trash;
  for (const list of [...(device.value?.lists.values() ?? []), ...(trash?.lists.values() ?? [])]) {
    if (list.ownerId !== current) ids.add(list.ownerId);
  }
  // Who trashed the task shown, when it's in the Trash: its own mark, or its list's.
  const trashed = shownTaskId.value === null ? undefined : trash?.tasks.get(shownTaskId.value);
  const by =
    trashed?.trashed?.by ??
    (trashed && device.value ? listTrashMark(device.value, trashed.listId)?.by : undefined);
  if (by !== undefined && by !== current) ids.add(by);
  return [...ids].sort();
});
watch(
  () => ownerIds.value.join(),
  () => {
    if (ownerIds.value.length > 0) controller.requestPeople(ownerIds.value);
  },
  { immediate: true },
);
const people = computed(() => {
  const known = new Map<Id, Person>();
  for (const id of ownerIds.value) {
    const found = person.value(id);
    if (found !== null) known.set(id, found);
  }
  return known;
});

const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));
const { now, timeZone } = useClock();
const view = computed(() =>
  ready.value === null || device.value === null || shownTaskId.value === null
    ? null
    : taskDetailView(device.value, ready.value.me, shownTaskId.value, people.value, {
        timeZone: timeZone.value,
        now: now.value,
        tagOrder: settings.value.tagOrder,
      }),
);
const content = computed(() =>
  ready.value !== null && device.value !== null
    ? pageContent(view.value !== null, device.value, ready.value.me.defaultListId)
    : 'loading',
);

/** It has faded out: the page under it may have to give focus back. */
function hidden(): void {
  taskDetailHidden.value = { at: Date.now() };
}

/** Closes the dialog, saving typed notes first (useTaskDialogHistory). */
function close(): Promise<void> {
  return closeDialog(savePending);
}

/** After leaving the task, it is gone from the device: go to the user's own tasks. */
async function goHome(): Promise<void> {
  await router.push('/');
}

/** Copies the task's link: the task over the page the app opens on, as a full address. */
async function copyLink(): Promise<void> {
  if (shownTaskId.value === null) return;
  await copyText(
    taskLinkUrl(serverUrl, shownTaskId.value, homePath(controller)),
    t('task.linkCopied'),
  );
}

// Notes show what the user types; they follow the task when it changes elsewhere. While a save
// is waiting or being stored, they don't: the task then shows an older value (e.g. "abc" stored
// while the user has typed on to "abcd"), which would undo the newer typing.
const notes = ref('');
const notesError = ref<string | null>(null);
const error = ref<string | null>(null);
const { notesEditor, showEditor, editNotes, editNotesFromClick, notesFocused, notesBlurred } =
  useNotesEditing(
    shownTaskId,
    notes,
    computed(() => view.value?.editable ?? false),
  );

// Notes save once typing pauses for a second, with no Undo notice (Undo spec): the text box's
// own undo works while typing. The task is fixed when the user types, so a save still pending
// when they switch tasks goes to the task they typed in, and so is what the typing started from.
const notesBase = new EditBase();
const pendingNotes = createPendingSave(
  async ({ taskId, value, basedOn }: { taskId: Id; value: string; basedOn: Id | null }) => {
    if (ready.value === null || value === device.value?.tasks.get(taskId)?.notes) return;
    notesError.value = failureKey(
      await ready.value.replica.setTaskField(taskId, 'notes', value, {
        basedOn: { notes: basedOn },
      }),
    );
  },
  1000,
);

/** Typing in the notes: `notes` still holds the text from before it. */
function typeNotes(value: string | number | null): void {
  const taskId = shownTaskId.value;
  if (ready.value === null || taskId === null) return;
  const { replica } = ready.value;
  notesBase.typing(notes.value, replica.state().tasks.get(taskId)?.notes ?? '', () =>
    replica.writer({ type: 'task', id: taskId }, 'notes'),
  );
  notes.value = String(value ?? '');
  toldNotesUnsaved = false;
  pendingNotes.schedule({ taskId, value: notes.value, basedOn: notesBase.current });
}

// See notes above: they follow the task, except over typing not yet stored. Another task shows
// its own notes at once.
const forThisTask = (save: { taskId: string }): boolean => save.taskId === shownTaskId.value;
watch(
  [shownTaskId, () => view.value?.notes],
  ([taskId, value], [previousId]) => {
    if (taskId === previousId && pendingNotes.busy(forThisTask)) return;
    notes.value = value ?? '';
    if (taskId !== previousId) {
      notesError.value = null;
      error.value = null;
    }
  },
  { immediate: true },
);

/**
 * Saves notes not saved yet, before the dialog shows another task or closes, the page goes away,
 * or the tab is hidden, closed or reloaded. TitleField does the same for a typed title.
 */
async function savePending(): Promise<void> {
  await pendingNotes.flush();
}
// Notes that can't be stored keep the dialog open once, saying so; leaving again leaves them.
let toldNotesUnsaved = false;
onBeforeRouteUpdate(async () => {
  try {
    await savePending();
  } catch (failed) {
    console.error(failed);
    if (toldNotesUnsaved) return true;
    toldNotesUnsaved = true;
    showNotice.error(errorNoticeOf(failed));
    return false;
  }
  return true;
});
useSaveWhenHidden(async () => {
  await savePending();
  // Refused (e.g. too long), so it's only on the screen.
  if (notesError.value !== null) throw new Error(notesError.value);
});
onBeforeUnmount(() => {
  savePending().catch((failed: unknown) => {
    console.error(failed);
  });
});

/** What goes by the task as it is now waits here for its title, which may be changing it. */
const titleSaves = new TitleSaves();

const {
  setCompleted,
  skip,
  completeForever,
  warning,
  warningOpen,
  warningError,
  choosing,
  choose,
} = useCompleteTask(error);
const taskActions = useTaskActions({ skip, completeForever });
/** Runs `action` for the task shown when it was asked for, once its title is saved. */
async function onTask(name: string, action: (taskId: Id) => void | Promise<void>): Promise<void> {
  const taskId = view.value?.id;
  // By task too: the same press on another task meanwhile is no repeat.
  if (taskId !== undefined) await titleSaves.whenSaved(`${name} ${taskId}`, () => action(taskId));
}
const isShown = (taskId: Id): boolean => open.value && view.value?.id === taskId;
/**
 * As `onTask`, for what opens over the dialog: not once it has closed or shows another task, and
 * only the first of those asked for meanwhile.
 */
function openOnTask(
  show: (taskId: Id, isStillShown: () => boolean) => void | Promise<void>,
): Promise<void> {
  return onTask('open', (taskId) =>
    isShown(taskId) ? show(taskId, () => isShown(taskId)) : undefined,
  );
}
const setDone = (done: boolean) => onTask('complete', (taskId) => setCompleted(taskId, done));
const skipOccurrence = () => onTask('skip', skip);
const completeForGood = () => onTask('completeForever', completeForever);
/** Skip this occurrence and Complete forever: for an editor of a task that repeats and isn't done. */
const repeatingActions = computed(
  () => view.value !== null && view.value.recurring && view.value.editable && !view.value.done,
);

/** Moves the task to another list, held with an Undo notice. */
async function moveTo(list: DetailList): Promise<void> {
  await onTask('move', async (taskId) => {
    const current = ready.value;
    if (current === null) return;
    const title = device.value?.tasks.get(taskId)?.title ?? '';
    error.value = failureKey(
      await current.undo.edit(notices.taskMoved(title, list.title), (options) =>
        current.replica.moveTask(taskId, list.id, options),
      ),
    );
  });
}

/**
 * Moves the task to the Trash, held with an Undo notice, after closing the dialog (which saves
 * typed notes first). The dialog has closed, so a refusal shows as an error notice.
 */
async function deleteShownTask(): Promise<void> {
  await onTask('delete', async (taskId) => {
    if (isShown(taskId)) await close();
    await taskActions.run('delete', taskId);
  });
}

const trashNotice = ref<InstanceType<typeof TrashNotice> | null>(null);

/**
 * Restores the trashed task shown (a task in a trashed list restores the list), as the Trash page
 * does: not held, with a plain notice. The dialog then shows it editable.
 */
async function restoreTask(): Promise<void> {
  const current = ready.value;
  const task = view.value;
  if (current === null || task?.trash == null) return;
  const listTitle = task.trash.listTitle;
  const result = await current.replica.restoreTask(task.id);
  error.value = failureKey(result);
  if (!result.ok) return;
  showNotice.plain(
    listTitle === null
      ? notices.restored(task.title)
      : notices.restoredWithList(task.title, listTitle),
  );
}

/** After confirming (TrashNotice): closes the dialog, then deletes the task for good. */
async function deletePermanently(): Promise<void> {
  const current = ready.value;
  const task = view.value;
  if (current === null || task === null) return;
  await close();
  const result = await current.replica.deletePermanently({ type: 'task', id: task.id });
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
}

const picking = ref(false);
const datesSection = ref<InstanceType<typeof TaskDates> | null>(null);
const { changeDate, dateWriter } = useDateEditing(view, error);
const { tagEdit } = useTagEditing(ready, view);
const tagsSection = ref<InstanceType<typeof TaskTags> | null>(null);
const tagPicker = ref<InstanceType<typeof TagPicker> | null>(null);

async function openTags(anchor: HTMLElement): Promise<void> {
  await openOnTask(() => {
    const edit = tagEdit();
    if (edit !== null) tagPicker.value?.open(anchor, edit);
  });
}

const closeButton = ref<QBtn | null>(null);

/**
 * Focus went back to what opened the picker, unless that has gone: the chip of a tag now unticked,
 * or all of them, when the task can't be changed any more.
 */
function tagsHidden(): void {
  const lost = (): boolean => (document.activeElement ?? document.body) === document.body;
  if (lost()) tagsSection.value?.focus();
  if (lost()) (closeButton.value?.$el as HTMLElement | undefined)?.focus();
}

const sharing = ref(false);
const {
  openAddLink,
  removeLink,
  setLinkKind,
  removeAllLinks,
  stopRepeating,
  editingReason,
  reasonLink,
  reasonError,
  savingReason,
  openEditReason,
  saveReason,
} = useLinkEditing(ready, error);
/** Not once the task repeats: it can't have links then. */
const addLink = (side: LinkSide) =>
  openOnTask((taskId) => {
    if (view.value?.canAddLinks === true) openAddLink(taskId, side);
  });
const removeTaskLinks = () => onTask('removeLinks', removeAllLinks);
const stopRepeatingTask = () => onTask('stopRepeating', stopRepeating);

// Search shows recently opened tasks: each task opened here (one the user can see) is noted.
watch(
  () => (open.value ? (view.value?.id ?? null) : null),
  (taskId) => {
    if (taskId !== null) {
      controller.noteRecentTask(taskId).catch((failed: unknown) => {
        console.error(failed);
      });
    }
  },
  { immediate: true },
);

// The command palette's commands for the open task, run here, where their state is.
watch(taskDetailRequest, (request) => {
  const task = view.value;
  if (request === null || task === null || request.taskId !== task.id) return;
  taskDetailRequest.value = null;
  // A trashed task is read-only: only its link can be copied.
  if (task.inTrash && request.action !== 'copyLink') return;
  switch (request.action) {
    case 'complete':
    case 'incomplete':
      void setDone(request.action === 'complete');
      return;
    case 'moveTo':
      if (task.moveTo.length > 0) picking.value = true;
      return;
    case 'schedule':
    case 'deadline':
      void datesSection.value?.open(request.action);
      return;
    case 'addPrerequisite':
    case 'addPostrequisite':
      void addLink(request.action === 'addPrerequisite' ? 'prerequisite' : 'postrequisite');
      return;
    case 'copyLink':
      void copyLink();
      return;
  }
});
</script>

<style scoped>
/* Its own height in the scrolling column: shrunk, its actions fell out of it, unseen. */
.repeats-with-links {
  flex: none;
}

.task-detail:not(.phone) {
  width: 860px;
  max-width: 90vw;
  max-height: 90vh;
}

.task-detail-bar {
  height: auto;
  min-height: 44px;
  padding: 4px 8px;
}

.back-button {
  max-width: 50%;
}

.task-detail-body {
  overflow: auto;
}

.task-detail-main {
  padding: 16px;
  min-width: 0;
}

.task-detail-side {
  width: 220px;
  flex: none;
  padding: 16px;
  border-left: 1px solid rgba(128, 128, 128, 0.3);
}

.attribute {
  border-bottom: 1px solid rgba(128, 128, 128, 0.2);
  padding: 2px 0;
}

/* Formatted notes, in a box like the text box they're edited in. */
.notes-view {
  /* Its full height: the column it's in would otherwise squeeze it. */
  flex: none;
  border: 1px solid rgba(128, 128, 128, 0.5);
  border-radius: 4px;
  padding: 4px 12px 12px;
  min-height: 56px;
}

.notes-view.editable {
  cursor: text;
}

.notes-view.editable:hover {
  border-color: rgba(128, 128, 128, 0.9);
}

.edit-notes {
  min-width: 24px;
  min-height: 24px;
}

/* Under the title's text, past its checkbox. */
.ideal-after,
.progress-line {
  padding-left: 44px;
  margin-top: 0;
}

/* In the Trash there's no checkbox to clear: under the title's text itself. */
.progress-line.no-checkbox {
  padding-left: 0;
}
</style>
