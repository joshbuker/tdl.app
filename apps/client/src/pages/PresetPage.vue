<template>
  <PlaceholderPage
    v-if="shown.kind === 'placeholder' && view?.content !== 'not-found'"
    v-bind="shown.placeholder"
    in-preset
  />
  <q-page v-else-if="shown.kind === 'not-found' || view?.content === 'not-found'" padding>
    <div role="alert">{{ $t(view?.notFoundKey ?? 'errors.not-found') }}</div>
  </q-page>
  <q-page v-else-if="view === null || view.content === 'loading'" padding class="flex flex-center">
    <q-spinner size="lg" color="primary" role="progressbar" :aria-label="$t('page.loading')" />
  </q-page>
  <q-page v-else ref="content">
    <div v-if="settingError !== null" role="alert" class="text-negative q-pa-md">
      {{ $t(settingError) }}
    </div>
    <EmptyState
      v-if="view.empty !== null"
      ref="emptyState"
      :empty="view.empty"
      :can-add="view.addToListId !== null"
      @show="showHidden"
      @add="addTask.open"
    />
    <TaskTreeView
      v-else-if="tree !== null"
      :key="`${presetId} ${direction}`"
      ref="taskTree"
      :view="tree"
      :direction="direction"
      :today="today"
    />
    <template v-else-if="list?.days">
      <section v-for="day in list.days" :key="day.date.toString()" :aria-labelledby="dayId(day)">
        <h2 :id="dayId(day)" class="day-heading text-subtitle2 q-px-md q-pt-md q-pb-xs q-my-none">
          {{ headingText(day.date) }}
          <span class="visually-hidden"> {{ fullDate(day.date) }}</span>
        </h2>
        <TaskListView
          :rows="day.rows"
          :today="today"
          @leaving="(id) => (leaving = id)"
          @settled="settle"
        />
      </section>
    </template>
    <TaskListView v-else-if="list !== null" :rows="list.rows" :today="today" />
  </q-page>
</template>

<script setup lang="ts">
import { isSavedPreset, type Id, type TreeDirection } from '@tdl/domain';
import type { QPage } from 'quasar';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import TaskListView from '@/components/TaskListView.vue';
import TaskTreeView from '@/components/TaskTreeView.vue';
import { useApp, useDevice, usePageMemory, useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import { useAddTaskHere, useCreateDialog } from '@/composables/useCreateDialog.ts';
import { useDateOptions } from '@/composables/useDateOptions.ts';
import { dayHeading } from '@/display/row-dates.ts';
import { presetPageView } from '@/display/preset-display.ts';
import { focusAfterGroupRemoval } from '@/display/row-focus.ts';
import { treePageView } from '@/display/tree-display.ts';
import { queueSettings, showHiddenChanges } from '@/forms/setting-changes.ts';
import PlaceholderPage from '@/pages/PlaceholderPage.vue';
import { dialogOf } from '@/shell/dialogs.ts';
import { focusIsLost, focusTaskRow } from '@/shell/focus.ts';
import { parsePresetRoute, presetContent } from '@/shell/navigation.ts';

// A preset on a page: its tasks on List (Upcoming by day) and Tree, and a placeholder on the pages
// not built yet.
const props = defineProps<{ presetId: string; page: string }>();
const { state, controller } = useApp();
const device = useDevice();
const settings = useSettings();
const { now, timeZone, today } = useClock();
const { t } = useI18n();

const shown = computed(() => presetContent(props.presetId, props.page));

/** The preset shown. On a page not built yet, only a saved one, to say so if it's gone. */
const preset = computed(() => {
  if (shown.value.kind === 'preset') return shown.value.preset;
  const id = parsePresetRoute(props.presetId, props.page)?.preset;
  return id !== undefined && isSavedPreset(id) ? id : null;
});

const onTree = computed(() => shown.value.kind === 'preset' && shown.value.page === 'tree');
const memory = usePageMemory();
const direction = computed((): TreeDirection => (memory.value.reversed ? 'before' : 'after'));

// Reversing changes the whole tree, so it is drawn anew (see its key) and starts from the top.
watch(direction, () => {
  window.scrollTo(0, 0);
});

const viewContext = computed(() => ({
  timeZone: timeZone.value,
  now: now.value,
  tagOrder: settings.value.tagOrder,
}));
/** What List shows. */
const list = computed(() => {
  if (preset.value === null || onTree.value) return null;
  if (state.value.kind !== 'ready' || device.value === null) return null;
  const { me } = state.value;
  return presetPageView(device.value, me, settings.value, preset.value, viewContext.value);
});
/** What Tree shows. */
const tree = computed(() => {
  if (preset.value === null || !onTree.value) return null;
  if (state.value.kind !== 'ready' || device.value === null) return null;
  const { me } = state.value;
  return treePageView(device.value, me, settings.value, preset.value, viewContext.value, {
    direction: direction.value,
    places: memory.value.open[direction.value],
  });
});
/** What both say of the page: whether the preset is there, and why it is empty. */
const view = computed(() => tree.value ?? list.value);

const dateOptions = useDateOptions(() => today.value);

const dayId = (day: { date: Temporal.PlainDate }): string => `day-${day.date.toString()}`;

function headingText(date: Temporal.PlainDate): string {
  const { label } = dayHeading(date, dateOptions.value);
  return 'key' in label ? t(label.key, label.params ?? {}) : label.text;
}

const fullDate = (date: Temporal.PlainDate): string => dayHeading(date, dateOptions.value).full;

const settingError = ref<string | null>(null);

watch(
  () => props.presetId,
  () => {
    settingError.value = null;
  },
);

const addTask = useAddTaskHere();
const createDialog = useCreateDialog();
const content = ref<QPage | null>(null);
const emptyState = ref<InstanceType<typeof EmptyState> | null>(null);
const taskTree = ref<InstanceType<typeof TaskTreeView> | null>(null);

// With nothing here, the next step is adding a task: on opening such a preset, or emptying one,
// + Add task has focus; not while the create dialog is open over the page (an Undo there can empty it),
// nor task detail or search (the open task trashed elsewhere empties it while a field there is typed in).
const route = useRoute();
/** A dialog is over the page, and focus is its own business. */
const covered = (): boolean =>
  createDialog.context.value !== null || dialogOf(route.query).kind !== 'none';
watch(
  [
    () => props.presetId,
    () => view.value?.empty?.kind === 'nothing' && view.value.addToListId !== null,
  ],
  async ([, ready]) => {
    if (!ready || covered()) return;
    await nextTick();
    emptyState.value?.focus();
  },
  { immediate: true },
);

/** Whether the page has tasks, or why it has none; null until that is known. */
const holds = computed(() => {
  if (view.value?.content !== 'found') return null;
  return view.value.empty?.kind ?? 'tasks';
});

// When the last row goes (e.g. it is completed while completed tasks are hidden, or deleted), its
// list goes too, and with it any focus in it: focus moves to what the page then shows, its button
// or else its message. Opening a page where nothing is, with no button, moves none.
watch([() => props.presetId, holds], async ([preset, now], [presetBefore, before]) => {
  if (now === before || now === null || now === 'tasks') return;
  if (now === 'nothing' && (before === null || preset !== presetBefore)) return;
  await nextTick();
  if (focusIsLost() && !covered()) emptyState.value?.focus();
});

const root = (): HTMLElement | undefined => content.value?.$el as HTMLElement | undefined;

/** The task being completed, skipped or deleted from its row on Upcoming, until that settles. */
let leaving: Id | null = null;

function settle(taskId: Id): void {
  if (leaving === taskId) leaving = null;
}

// On Upcoming each day is a list of its own. When its only task goes, so does the list, before it
// can move focus on: focus then moves to the next day, or else the one before.
watch(
  () =>
    (list.value?.days ?? []).map((day) => ({
      key: day.date.toString(),
      ids: day.rows.map((row) => row.id),
    })),
  async (after, before) => {
    const id = leaving;
    if (id === null) return;
    const dayOf = (days: typeof after) => days.find(({ ids }) => ids.includes(id))?.key;
    if (dayOf(after) === dayOf(before)) return;
    // Its row has gone from its day, so no list is left to say that it settled.
    leaving = null;
    const next = focusAfterGroupRemoval(before, after, id);
    await nextTick();
    if (next !== null && focusIsLost()) focusTaskRow(root(), next);
  },
);

/** Shows what is hidden here. The button goes, so focus moves to the first task. */
async function showHidden(): Promise<void> {
  if (shown.value.kind !== 'preset') return;
  const { preset: here } = shown.value;
  settingError.value = await queueSettings(controller, (stored) => showHiddenChanges(stored, here));
  await nextTick();
  if (!focusIsLost()) return;
  if (taskTree.value !== null) taskTree.value.focusCurrent();
  else focusTaskRow(root(), null);
}
</script>
