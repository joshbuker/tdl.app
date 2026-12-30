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
    <template v-else-if="view.days !== null">
      <section v-for="day in view.days" :key="day.date.toString()" :aria-labelledby="dayId(day)">
        <h2 :id="dayId(day)" class="day-heading text-subtitle2 q-px-md q-pt-md q-pb-xs q-my-none">
          {{ headingText(day.date) }}
          <span class="visually-hidden"> {{ fullDate(day.date) }}</span>
        </h2>
        <TaskListView :rows="day.rows" :today="today" />
      </section>
    </template>
    <TaskListView v-else :rows="view.rows" :today="today" />
  </q-page>
</template>

<script setup lang="ts">
import { isSavedPreset } from '@tdl/domain';
import type { QPage } from 'quasar';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import TaskListView from '@/components/TaskListView.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import { useAddTaskHere, useCreateDialog } from '@/composables/useCreateDialog.ts';
import { hour12Of } from '@/display/date-text.ts';
import { dayHeading } from '@/display/row-dates.ts';
import { presetPageView } from '@/display/preset-display.ts';
import { queueSettings, showHiddenChanges } from '@/forms/setting-changes.ts';
import PlaceholderPage from '@/pages/PlaceholderPage.vue';
import { dialogOf } from '@/shell/dialogs.ts';
import { parsePresetRoute, presetContent } from '@/shell/navigation.ts';

// A preset on a page: its tasks on List (Upcoming by day), and a placeholder on the pages not
// built yet.
const props = defineProps<{ presetId: string; page: string }>();
const { state, controller } = useApp();
const device = useDevice();
const settings = useSettings();
const { now, timeZone, today } = useClock();
const { locale, t } = useI18n();

const shown = computed(() => presetContent(props.presetId, props.page));

/** The preset shown. On a page not built yet, only a saved one, to say so if it's gone. */
const preset = computed(() => {
  if (shown.value.kind === 'preset') return shown.value.preset;
  const id = parsePresetRoute(props.presetId, props.page)?.preset;
  return id !== undefined && isSavedPreset(id) ? id : null;
});

const view = computed(() => {
  if (preset.value === null) return null;
  if (state.value.kind !== 'ready' || device.value === null) return null;
  return presetPageView(device.value, state.value.me, settings.value, preset.value, {
    timeZone: timeZone.value,
    now: now.value,
    tagOrder: settings.value.tagOrder,
  });
});

function dayOptions() {
  return {
    locale: locale.value,
    timeZone: timeZone.value,
    hour12: hour12Of(settings.value.timeFormat),
    today: today.value,
  };
}

const dayId = (day: { date: Temporal.PlainDate }): string => `day-${day.date.toString()}`;

function headingText(date: Temporal.PlainDate): string {
  const { label } = dayHeading(date, dayOptions());
  return 'key' in label ? t(label.key, label.params ?? {}) : label.text;
}

const fullDate = (date: Temporal.PlainDate): string => dayHeading(date, dayOptions()).full;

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

// With nothing here, the next step is adding a task: on opening such a preset, or emptying one,
// + Add task has focus; not while the create dialog is open over the page (an Undo there can empty it),
// nor task detail or search (the open task trashed elsewhere empties it while a field there is typed in).
const route = useRoute();
watch(
  [
    () => props.presetId,
    () => view.value?.empty?.kind === 'nothing' && view.value.addToListId !== null,
  ],
  async ([, ready]) => {
    if (!ready || createDialog.context.value !== null) return;
    if (dialogOf(route.query).kind !== 'none') return;
    await nextTick();
    emptyState.value?.focus();
  },
  { immediate: true },
);

// When the filters or toggles come to hide every task (e.g. the last one is completed while
// completed tasks are hidden), the list goes, and with it any focus in it: focus moves to Show them.
watch(
  () => view.value?.empty?.kind === 'filtered',
  async (filtered) => {
    if (!filtered) return;
    await nextTick();
    if (document.activeElement === null || document.activeElement === document.body) {
      emptyState.value?.focus();
    }
  },
);

/** Shows what is hidden here. The button goes, so focus moves to the first task. */
async function showHidden(): Promise<void> {
  if (shown.value.kind !== 'preset') return;
  const { preset: here } = shown.value;
  settingError.value = await queueSettings(controller, (stored) => showHiddenChanges(stored, here));
  await nextTick();
  if (document.activeElement === null || document.activeElement === document.body) {
    (content.value?.$el as HTMLElement | undefined)
      ?.querySelector<HTMLElement>('[data-task-id] :is([role="checkbox"], a)')
      ?.focus();
  }
}
</script>
