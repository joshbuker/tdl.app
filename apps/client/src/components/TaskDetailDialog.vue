<template>
  <!-- Task detail over the page the user was on, full screen on phones (Edit a task spec). The
  task lives in the address (shell/dialogs.ts), so changing the route mustn't dismiss it. -->
  <q-dialog
    :model-value="open"
    :maximized="phone"
    no-route-dismiss
    :aria-label="$t('task.dialog')"
    @update:model-value="(value: boolean) => !value && void close()"
  >
    <q-card class="task-detail column no-wrap" :class="{ phone }">
      <q-bar class="task-detail-bar q-gutter-x-xs">
        <q-btn
          v-if="back !== null"
          flat
          dense
          no-caps
          icon="chevron_left"
          :label="phone ? (back.title ?? $t('task.back')) : backLabel"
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
            flat
            dense
            no-caps
            icon="account_tree"
            :label="phone ? undefined : $t('task.showInGraph')"
            :aria-label="$t('task.showInGraph')"
            :to="placeholderPath('showInGraph')"
          />
          <q-btn flat dense icon="more_horiz" :aria-label="$t('task.more')" aria-haspopup="menu">
            <q-menu>
              <q-list dense style="min-width: 160px">
                <q-item v-if="phone" v-close-popup clickable role="menuitem" @click="copyLink">
                  <q-item-section side><q-icon name="link" /></q-item-section>
                  <q-item-section>{{ $t('task.copyLink') }}</q-item-section>
                </q-item>
                <!-- Deleting comes with the Trash (plan 3). -->
                <q-item v-close-popup clickable role="menuitem" :to="placeholderPath('deleteTask')">
                  <q-item-section side><q-icon name="delete" /></q-item-section>
                  <q-item-section>{{ $t('task.delete') }}</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
        </template>
        <q-btn flat dense icon="close" :aria-label="$t('task.close')" @click="close" />
      </q-bar>

      <div v-if="view !== null" class="task-detail-body col row no-wrap">
        <div class="task-detail-main col column no-wrap q-gutter-y-sm">
          <div class="row items-start no-wrap">
            <!-- Round, as in the wireframes. -->
            <q-checkbox
              checked-icon="check_circle"
              unchecked-icon="radio_button_unchecked"
              :model-value="view.done"
              :disable="!view.editable"
              :aria-label="$t('task.completed')"
              class="q-mt-sm"
              @update:model-value="setCompleted"
            />
            <TitleField
              :key="view.id"
              class="col title-field"
              :title="view.title"
              :label="$t('task.title')"
              :readonly="!view.editable"
              :save="renameTask"
            />
          </div>

          <!-- Phones: the attributes as chips under the title. In 1b only the list is one. -->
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
            <q-chip outline disable icon="add" :label="$t('task.addAttribute')" />
          </div>

          <q-input
            v-model="notes"
            :readonly="!view.editable"
            type="textarea"
            autogrow
            outlined
            :label="$t('task.notes')"
            :error="notesError !== null"
            :error-message="notesError === null ? undefined : $t(notesError)"
            @update:model-value="scheduleNotes"
          />
          <div v-if="error !== null" role="alert" class="text-negative">{{ $t(error) }}</div>

          <TaskLinks
            :heading="$t('task.prerequisites')"
            :add-label="$t('task.addPrerequisite')"
            :links="view.prerequisites"
            :editable="view.editable"
            :link-to="linkTo"
            @add="openAddLink('prerequisite')"
            @remove="removeLink"
          />
          <TaskLinks
            :heading="$t('task.postrequisites')"
            :add-label="$t('task.addPostrequisite')"
            :links="view.postrequisites"
            :editable="view.editable"
            :link-to="linkTo"
            @add="openAddLink('postrequisite')"
            @remove="removeLink"
          />

          <!-- Placeholders until their plans: subtasks (3) and comments (7). -->
          <section :aria-label="$t('task.subtasks')" class="row items-center no-wrap">
            <h2 class="text-overline text-grey col q-my-none">{{ $t('task.subtasks') }}</h2>
            <q-btn
              flat
              dense
              no-caps
              size="sm"
              color="primary"
              icon="add"
              :label="$t('task.addSubtask')"
              :to="placeholderPath('subtasks')"
            />
          </section>
          <section :aria-label="$t('task.comments')" class="row items-center no-wrap">
            <h2 class="text-overline text-grey col q-my-none">{{ $t('task.comments') }}</h2>
            <q-btn
              flat
              dense
              no-caps
              size="sm"
              color="primary"
              icon="add"
              :label="$t('task.addComment')"
              :to="placeholderPath('comments')"
            />
          </section>
          <!-- The slice's history list, until plan 3 builds Activity. -->
          <section :aria-label="$t('task.activity')">
            <h2 class="text-overline text-grey q-my-none">{{ $t('task.activity') }}</h2>
            <TaskHistory :rows="history" />
          </section>
        </div>

        <!-- Wide screens: the attributes on the right. In 1b only the list. -->
        <div v-if="!phone" class="task-detail-side">
          <h2 class="text-overline text-grey q-my-none">{{ $t('task.organize') }}</h2>
          <div class="row items-center no-wrap attribute">
            <span class="col text-grey-5">{{ $t('task.list') }}</span>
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
                  <q-item
                    v-for="list in view.moveTo"
                    :key="list.id"
                    v-close-popup
                    clickable
                    role="menuitem"
                    @click="moveTo(list)"
                  >
                    <q-item-section side>
                      <q-icon :name="list.icon" :style="{ color: list.color }" />
                    </q-item-section>
                    <q-item-section>
                      <q-item-label>{{ list.title }}</q-item-label>
                      <q-item-label v-if="list.owner !== null" caption>
                        {{ ownerLabel(list.owner) }}
                      </q-item-label>
                    </q-item-section>
                  </q-item>
                </q-list>
              </q-menu>
            </q-btn>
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
          <q-item
            v-for="list in view.moveTo"
            :key="list.id"
            v-close-popup
            clickable
            @click="moveTo(list)"
          >
            <q-item-section side>
              <q-icon :name="list.icon" :style="{ color: list.color }" />
            </q-item-section>
            <q-item-section>
              <q-item-label>{{ list.title }}</q-item-label>
              <q-item-label v-if="list.owner !== null" caption>
                {{ ownerLabel(list.owner) }}
              </q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </q-dialog>

    <AddLinkDialog
      v-model="addingLink"
      :title="
        addingDirection === 'prerequisite'
          ? $t('task.addPrerequisite')
          : $t('task.addPostrequisite')
      "
      :options="options"
      :error="addLinkError"
      @pick="addLink"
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
import type { Id, Person, Validated } from '@tdl/domain';
import { copyToClipboard, useQuasar } from 'quasar';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import AddLinkDialog from '@/components/AddLinkDialog.vue';
import ShareDialog from '@/components/ShareDialog.vue';
import TaskHistory from '@/components/TaskHistory.vue';
import TaskLinks from '@/components/TaskLinks.vue';
import TitleField from '@/components/TitleField.vue';
import { useApp, useDevice, usePeople } from '@/composables/useApp.ts';
import { useSaveWhenHidden } from '@/composables/useSaveWhenHidden.ts';
import { peopleLabel, SHARE_PEOPLE_KEYS } from '@/display/sharing-display.ts';
import { pageContent } from '@/display/sync-display.ts';
import { taskDetailView, type DetailList, type ListOwner } from '@/display/task-detail-display.ts';
import { historyRows, taskOptions, type TaskOption } from '@/display/task-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { createPendingSave } from '@/forms/pending-save.ts';
import {
  closeStep,
  dialogEntryOf,
  dialogOf,
  linkedState,
  taskLinkPath,
  withDialog,
} from '@/shell/dialogs.ts';
import { homePath } from '@/shell/navigation.ts';
import { notices } from '@/shell/notices.ts';
import { placeholderPath } from '@/shell/placeholders.ts';
import { playCompletionSound } from '@/shell/sounds.ts';

// Task detail, mounted once in the layout and opened by `?task=<id>` over any page (see
// shell/dialogs.ts for the history it keeps). Choosing a linked task opens it in place, one
// history entry deeper; Back goes back one entry, and Close leaves every entry of the dialog.
const { state, controller } = useApp();
const device = useDevice();
const route = useRoute();
const router = useRouter();
const $q = useQuasar();
const { t } = useI18n();
const phone = computed(() => $q.screen.lt.sm);

const dialog = computed(() => dialogOf(route.query));
const open = computed(() => dialog.value.kind === 'task');
// The task shown: it stays while the dialog closes, so the content doesn't change as it fades.
const shownTaskId = ref<Id | null>(null);
watch(
  dialog,
  (current) => {
    if (current.kind === 'task') shownTaskId.value = current.taskId;
  },
  { immediate: true },
);

// The history entry's dialog state (read again on every navigation, after the entry changes).
const entry = computed(() => {
  void route.fullPath;
  return dialogEntryOf(router.options.history.state);
});

/** Back, once the user has moved to a linked task: the task it returns to, when known. */
const back = computed((): { title: string | null } | null => {
  if (entry.value === null || entry.value.depth === 0) return null;
  const previous = router.options.history.state.back;
  if (typeof previous !== 'string') return { title: null };
  const before = dialogOf(router.resolve(previous).query);
  const title = before.kind === 'task' ? device.value?.tasks.get(before.taskId)?.title : undefined;
  return { title: title ?? null };
});
const backLabel = computed(() =>
  back.value?.title == null ? t('task.back') : t('task.backTo', { title: back.value.title }),
);

const person = usePeople();
// The names of the people who own the user's shared lists, asked for once.
const ownerIds = computed(() => {
  const current = state.value.kind === 'ready' ? state.value.me.userId : null;
  const ids = new Set<Id>();
  for (const list of device.value?.lists.values() ?? []) {
    if (list.ownerId !== current) ids.add(list.ownerId);
  }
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
const view = computed(() =>
  ready.value === null || device.value === null || shownTaskId.value === null
    ? null
    : taskDetailView(device.value, ready.value.me, shownTaskId.value, people.value),
);
const content = computed(() =>
  ready.value !== null && device.value !== null
    ? pageContent(view.value !== null, device.value, ready.value.me.defaultListId)
    : 'loading',
);
// Read from the state itself, which the controller triggers in place when the replica changes.
const history = computed(() =>
  state.value.kind !== 'ready' || shownTaskId.value === null
    ? []
    : historyRows(state.value.replica.history(shownTaskId.value), state.value.me.userId),
);

function ownerLabel(owner: ListOwner): string {
  const label = peopleLabel(owner.person, false, 'short', SHARE_PEOPLE_KEYS);
  return 'key' in label ? t(label.key) : label.text;
}

/** Where choosing a linked task goes: the same page, one dialog entry deeper. */
function linkTo(taskId: Id): RouteLocationRaw {
  return {
    query: withDialog(route.query, { kind: 'task', taskId }),
    state: linkedState(entry.value),
  };
}

/** Goes `steps` entries back in the history, once the router has followed. */
function goBack(steps: number): Promise<void> {
  return new Promise((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
    router.go(-steps);
  });
}

/**
 * Closes the dialog: back past its entries to the page it opened over, so the page is as it was
 * (closeStep); or, when the dialog came with the address, to the same address without it.
 */
async function close(): Promise<void> {
  if (dialogOf(route.query).kind !== 'task') return;
  await savePending();
  const step = closeStep(entry.value);
  if (step.back > 0) await goBack(step.back);
  if (step.thenReplace) {
    await router.replace({ query: withDialog(route.query, { kind: 'none' }) });
  }
}

/** After leaving the task, it is gone from the device: go to the user's own tasks. */
async function goHome(): Promise<void> {
  await router.push('/');
}

/** Copies the task's link: the task over the page the app opens on, as a full address. */
async function copyLink(): Promise<void> {
  if (shownTaskId.value === null) return;
  const path = router.resolve(taskLinkPath(shownTaskId.value, homePath(controller))).href;
  await copyToClipboard(new URL(path, location.origin).href);
  $q.notify({ message: t('task.linkCopied'), position: 'bottom', timeout: 1500 });
}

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
 * Renames the task, held with an Undo notice (TitleField saves on Enter or leaving the field).
 * Fixed to the task shown when it was made, so a rename saved as the dialog switches tasks goes
 * to the task typed in.
 */
const renameTask = computed(() => {
  const taskId = shownTaskId.value;
  return async (title: string): Promise<Validated<void>> => {
    const current = ready.value;
    if (current === null || taskId === null) return { ok: true, value: undefined };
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
  if (shownTaskId.value === null) return;
  pendingNotes.schedule({ taskId: shownTaskId.value, value: String(value ?? '') });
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
onBeforeRouteUpdate(savePending);
useSaveWhenHidden(savePending);
onBeforeUnmount(() => {
  savePending().catch((failed: unknown) => {
    console.error(failed);
  });
});

async function setCompleted(done: boolean): Promise<void> {
  const current = ready.value;
  const task = view.value;
  if (current === null || task === null) return;
  const completedAt = done ? new Date().toISOString() : null;
  const notice = done ? notices.completed(task.title) : notices.uncompleted(task.title);
  const result = await current.undo.edit(notice, (options) =>
    current.replica.setTaskField(task.id, 'completedAt', completedAt, options),
  );
  error.value = failure(result);
  if (result.ok) playCompletionSound(done, controller.settings());
}

/** Moves the task to another list, held with an Undo notice. */
async function moveTo(list: DetailList): Promise<void> {
  const current = ready.value;
  const task = view.value;
  if (current === null || task === null) return;
  error.value = failure(
    await current.undo.edit(notices.taskMoved(task.title, list.title), (options) =>
      current.replica.moveTask(task.id, list.id, options),
    ),
  );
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

// Until the create dialog's linked mode (Task 11), "+ Add" picks an existing task.
const picking = ref(false);
const sharing = ref(false);
const addingLink = ref(false);
const addingDirection = ref<'prerequisite' | 'postrequisite'>('prerequisite');
const addLinkError = ref<string | null>(null);

function openAddLink(direction: 'prerequisite' | 'postrequisite'): void {
  addingDirection.value = direction;
  addLinkError.value = null;
  addingLink.value = true;
}

function options(search: string): TaskOption[] {
  return device.value === null || shownTaskId.value === null
    ? []
    : taskOptions(device.value, shownTaskId.value, search);
}

async function addLink(otherId: string): Promise<void> {
  const current = ready.value;
  const taskId = shownTaskId.value;
  if (current === null || taskId === null) return;
  const [prerequisiteId, postrequisiteId] =
    addingDirection.value === 'prerequisite' ? [otherId, taskId] : [taskId, otherId];
  const result = await current.undo.edit(notices.linked(), (options) =>
    current.replica.addLink(prerequisiteId, postrequisiteId, 'hard', '', options),
  );
  if (!result.ok) {
    addLinkError.value = errorKey(result.rejection.code);
    return;
  }
  addingLink.value = false;
}
</script>

<style scoped>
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

/* The title, larger, as in the wireframes. */
.title-field :deep(.q-field__native) {
  font-size: 1.25rem;
  font-weight: 600;
}
</style>
