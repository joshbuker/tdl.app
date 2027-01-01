<template>
  <div v-if="error !== null" role="alert" class="text-negative">{{ $t(error) }}</div>
  <!-- Focusable, for when a completed row leaves and no other row is left to take focus. -->
  <q-list ref="list" separator tabindex="-1">
    <!-- On phones the row's menu has no ⋮: a long press opens it. Quasar stops the click that ends one. -->
    <q-item
      v-for="task in rows"
      :key="task.id"
      v-touch-hold="phone ? () => openMenu(task.id) : undefined"
      dense
      :data-task-id="task.id"
      :class="{ holdable: phone }"
      @contextmenu="onContextMenu($event, task.id)"
    >
      <q-item-section v-if="editable.has(task.id)" side>
        <!-- Round, as in the wireframes. -->
        <q-checkbox
          checked-icon="check_circle"
          unchecked-icon="radio_button_unchecked"
          :model-value="task.completed"
          :aria-label="$t('list.complete', { title: task.title })"
          @update:model-value="(done: boolean) => complete(task.id, done)"
        />
      </q-item-section>
      <q-item-section>
        <q-item-label class="row items-center q-gutter-x-sm">
          <!-- Plain text in the theme's colour; still a link, which opens the task's dialog. -->
          <router-link
            :to="taskLink(task.id)"
            class="task-title ellipsis"
            :class="{ 'text-strike': task.completed }"
          >
            {{ task.title }}
          </router-link>
          <!-- Named outside the icon, which Quasar hides from screen readers. -->
          <span
            v-if="task.hasNotes"
            role="img"
            class="row items-center muted"
            :aria-label="$t('list.hasNotes')"
          >
            <q-icon name="notes" size="16px" />
          </span>
          <!-- How many tasks wait on it, "⤷ 4", read out in words. -->
          <span
            v-if="task.blocks > 0"
            role="img"
            class="row items-center no-wrap text-caption muted"
            :aria-label="$t('list.blocks', { count: task.blocks }, task.blocks)"
          >
            <q-icon name="subdirectory_arrow_right" size="16px" />
            <span>{{ task.blocks }}</span>
          </span>
          <q-badge v-if="task.nextUp" outline color="primary" :label="$t('list.nextUp')" />
          <!-- Subtask progress, "1/3", read out in words. -->
          <span
            v-if="task.subtasks !== null"
            role="img"
            class="subtask-progress row items-center no-wrap text-caption"
            :aria-label="$t('list.subtasks', { ...task.subtasks })"
          >
            <q-icon name="checklist" size="16px" class="q-mr-xs" />
            <span>{{ $t('list.subtaskCount', { ...task.subtasks }) }}</span>
          </span>
        </q-item-label>
        <q-item-label v-if="task.idealAfter !== null" caption>
          <IdealAfterHint :hint="task.idealAfter" />
        </q-item-label>
        <q-item-label
          v-if="
            lines(task).schedule !== null ||
            lines(task).deadline !== null ||
            task.highPriority ||
            task.tags.length > 0
          "
          caption
          class="row items-center q-gutter-x-sm row-dates"
        >
          <span v-if="lines(task).schedule !== null" class="row items-center no-wrap">
            <q-icon name="event" size="16px" class="q-mr-xs" aria-hidden="true" />
            <span>{{ render(lines(task).schedule) }}</span>
            <span
              v-if="task.repeats"
              role="img"
              class="row items-center q-ml-xs"
              :aria-label="$t('list.repeats')"
            >
              <q-icon name="repeat" size="16px" />
            </span>
            <span v-if="lines(task).duration !== null" class="q-ml-sm">
              {{ $t('list.lasts', { duration: render(lines(task).duration) }) }}
            </span>
          </span>
          <span
            v-if="lines(task).deadline !== null"
            class="row items-center no-wrap"
            :class="{ overdue: lines(task).deadline?.overdue }"
            data-deadline
          >
            <q-icon name="flag" size="16px" class="q-mr-xs" aria-hidden="true" />
            <span>{{ deadlineText(task) }}</span>
          </span>
          <span v-if="task.highPriority" class="row items-center no-wrap text-weight-medium">
            <q-icon name="priority_high" size="16px" class="q-mr-xs" aria-hidden="true" />
            <span>{{ $t('list.highPriority') }}</span>
          </span>
          <TagChips v-if="task.tags.length > 0" :tags="task.tags" :limit="tagLimit" />
        </q-item-label>
        <q-item-label v-if="task.completedAt !== null" caption>
          {{
            $t('list.completedAt', {
              when: dateTime(
                task.completedAt,
                locale,
                settings.timeZone,
                hour12Of(settings.timeFormat),
              ),
            })
          }}
        </q-item-label>
      </q-item-section>
      <q-item-section v-if="task.list !== null" side>
        <!-- The list's chip: its icon and title on its colour. -->
        <span
          class="list-chip row items-center no-wrap"
          :style="{ background: task.list.color, color: task.list.textColor }"
        >
          <q-icon :name="task.list.icon" size="14px" class="q-mr-xs" /><span class="ellipsis">{{
            task.list.title
          }}</span>
        </span>
      </q-item-section>
      <TaskRowMenu
        :ref="(menu) => keepMenu(task.id, menu as RowMenu | null)"
        :task-id="task.id"
        :title="task.title"
        :to="taskLink(task.id)"
        class="self-center"
        :class="{ 'q-ml-sm': !phone }"
        @leaving="leave(task.id)"
      />
    </q-item>
  </q-list>
  <CompleteBlockedDialog
    v-model="warningOpen"
    :warning="warning"
    :error="warningError"
    :choosing="choosing"
    @choose="choose"
    @hide="warningHidden"
  />
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import { useQuasar, type QList } from 'quasar';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, type RouteLocationRaw } from 'vue-router';
import CompleteBlockedDialog from '@/components/CompleteBlockedDialog.vue';
import IdealAfterHint from '@/components/IdealAfterHint.vue';
import TagChips from '@/components/TagChips.vue';
import TaskRowMenu from '@/components/TaskRowMenu.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import { useCompleteTask } from '@/composables/useCompleteTask.ts';
import { dateTime } from '@/display/date-display.ts';
import { hour12Of, renderText, type Text } from '@/display/date-text.ts';
import { rowDateLines } from '@/display/row-dates.ts';
import { focusAfterRemoval } from '@/display/row-focus.ts';
import { canEditTask } from '@/display/sharing-display.ts';
import type { TaskRow } from '@/display/task-display.ts';
import { openedState, withDialog } from '@/shell/dialogs.ts';
import { focusIsLost, focusTaskRow } from '@/shell/focus.ts';

// A page's tasks as a list: a checkbox for those the user may edit, a link to each, whether it has
// notes, how many tasks it blocks, its list when the tasks span several, its tags, what it's ideally
// after, whether it is next up, when it was completed, and a menu.
const props = defineProps<{ rows: TaskRow[]; today: Temporal.PlainDate }>();
const emit = defineEmits<{
  /** The user completes, skips or deletes this task here, which may take its row away. */
  leaving: [taskId: Id];
}>();
const { state } = useApp();
const { locale, t } = useI18n();
const settings = useSettings();
const device = useDevice();
const $q = useQuasar();
const phone = computed(() => $q.screen.lt.sm);
/** Phones show two of a task's tags, then "+N". */
const tagLimit = computed(() => (phone.value ? 2 : null));

const editable = computed(() => {
  const current = device.value;
  if (state.value.kind !== 'ready' || current === null) return new Set<string>();
  const { userId } = state.value.me;
  return new Set(
    props.rows.filter((task) => canEditTask(current, userId, task.id)).map((t) => t.id),
  );
});

/** The date lines of a row, in the account's zone. */
function lines(task: TaskRow): ReturnType<typeof rowDateLines> {
  return rowDateLines(task, {
    locale: locale.value,
    timeZone: settings.value.timeZone,
    hour12: hour12Of(settings.value.timeFormat),
    today: props.today,
  });
}

function render(text: Text | null): string {
  return renderText(t, text);
}

function deadlineText(task: TaskRow): string {
  const { deadline } = lines(task);
  return deadline === null ? '' : t(deadline.labelKey, { when: render(deadline.when) });
}

const error = ref<string | null>(null);
const { setCompleted, warning, warningOpen, warningError, choosing, choose } =
  useCompleteTask(error);

// A row whose task is completed (while completed tasks are hidden), skipped or deleted here leaves
// the list, taking focus with it: focus moves to the next row, else the one before, else the list
// (WCAG 2.2: focus isn't lost). Through the warning, it moves once the warning has closed.
const list = ref<QList | null>(null);
/**
 * The row last completed from its checkbox, or acted on from its menu, until it leaves or the
 * warning closes.
 */
let leaving: Id | null = null;
/** Where focus goes once the warning has closed: a row, or null for the list. */
let focusOnHide: { id: Id | null } | null = null;

function leave(taskId: Id): void {
  leaving = taskId;
  emit('leaving', taskId);
}

function complete(taskId: Id, done: boolean): void {
  if (done) leave(taskId);
  else leaving = null;
  void setCompleted(taskId, done);
}

function focusRow(id: Id | null): void {
  const element = list.value?.$el as HTMLElement | undefined;
  if (element === undefined || !element.isConnected) return;
  if (id === null || !focusTaskRow(element, id)) element.focus();
}

/**
 * Called before the rows change on the page: a row that moves, as when it's completed or sorted
 * anew, loses focus as Vue puts it in its new place, and gets it back. The page doesn't scroll
 * after it, so whoever ticks a task keeps their place in the list. Focus that has gone elsewhere
 * meanwhile stays there.
 */
async function keepFocus(): Promise<void> {
  const held = document.activeElement;
  const element = list.value?.$el as HTMLElement | undefined;
  if (!(held instanceof HTMLElement) || element?.contains(held) !== true) return;
  await nextTick();
  if (held.isConnected && focusIsLost()) {
    held.focus({ preventScroll: true });
  }
}

watch(
  () => props.rows.map((row) => row.id),
  async (after, before) => {
    const id = leaving;
    if (id === null || after.includes(id)) {
      await keepFocus();
      return;
    }
    leaving = null;
    const target = focusAfterRemoval(before, after, id);
    if (warningOpen.value) {
      focusOnHide = { id: target };
      return;
    }
    await nextTick();
    // It may have left later, with the user elsewhere.
    if (focusIsLost()) focusRow(target);
  },
);

function warningHidden(): void {
  const pending = focusOnHide;
  focusOnHide = null;
  leaving = null;
  if (pending !== null) focusRow(pending.id);
}

type RowMenu = InstanceType<typeof TaskRowMenu>;
const menus = new Map<Id, RowMenu>();

function keepMenu(taskId: Id, menu: RowMenu | null): void {
  if (menu === null) menus.delete(taskId);
  else menus.set(taskId, menu);
}

/** Opens a row's menu where it has no ⋮, if it isn't open yet: a long press can ask twice. */
function openMenu(taskId: Id): void {
  const row = (list.value?.$el as HTMLElement | undefined)?.querySelector(
    `[data-task-id="${CSS.escape(taskId)}"]`,
  );
  // A press on the row may not have given it focus: then its title gets it when the menu closes.
  const held = row?.contains(document.activeElement) === true;
  menus.get(taskId)?.open(held ? undefined : (row?.querySelector('a') ?? undefined));
}

/**
 * A right click, or a long press where the browser says so itself (Android): on phones and in
 * windows as narrow, it opens the row's menu in place of the browser's for the link.
 */
function onContextMenu(event: Event, taskId: Id): void {
  if (!phone.value) return;
  event.preventDefault();
  openMenu(taskId);
}

const route = useRoute();

/** A row's link: the task's dialog over this page. */
function taskLink(taskId: string): RouteLocationRaw {
  return { query: withDialog(route.query, { kind: 'task', taskId }), state: openedState() };
}
</script>

<style scoped>
/* A long press is for the row's menu: not for selecting text, nor the iPhone's menu for links. */
.holdable {
  -webkit-touch-callout: none;
  user-select: none;
}

.row-dates {
  row-gap: 0;
}

/* Red, with the word "Overdue" beside it; chosen per theme to keep 4.5:1 on the page. */
.overdue {
  color: #b00020;
  font-weight: 500;
}

.body--dark .overdue {
  color: #ff8a80;
}

/* As wide as its words; cut short as the line fills up, but what comes after it goes to a line of
   its own before it is cut to less than 6rem. */
.task-title {
  flex: 1 1 6rem;
  min-width: 0;
  max-width: max-content;
  color: inherit;
  text-decoration: none;
}

.task-title:hover {
  text-decoration: underline;
}

.task-title.text-strike {
  text-decoration: line-through;
}

.subtask-progress {
  flex: none;
  opacity: 0.8;
}

.list-chip {
  max-width: min(12rem, 30vw);
  border-radius: 4px;
  padding: 0 6px;
  font-size: 12px;
  line-height: 20px;
}
</style>
