<template>
  <PlaceholderPage v-if="shown.kind === 'placeholder'" v-bind="shown.placeholder" in-preset />
  <q-page v-else-if="shown.kind === 'not-found' || view?.content === 'not-found'" padding>
    <div role="alert">{{ $t('errors.not-found') }}</div>
  </q-page>
  <q-page v-else-if="view === null || view.content === 'loading'" padding class="flex flex-center">
    <q-spinner size="lg" color="primary" role="progressbar" :aria-label="$t('page.loading')" />
  </q-page>
  <q-page v-else>
    <!-- The header names the preset, and offers Share for a list (AppHeader). Until the create
    dialog (plan 1b), tasks are added here: a compact field above the list, filled so focus shows
    (Quasar underlines a filled field in the accent colour while it has focus). -->
    <q-form v-if="view.addToListId !== null" class="q-pa-sm" @submit="addTask">
      <q-input
        ref="newTaskInput"
        v-model="newTask"
        dense
        filled
        hide-bottom-space
        :placeholder="$t('list.newTask')"
        :aria-label="$t('list.newTask')"
        :error="newTaskError !== null"
        :error-message="newTaskError === null ? undefined : $t(newTaskError)"
      >
        <template #prepend><q-icon name="add" /></template>
      </q-input>
    </q-form>
    <div v-if="settingError !== null" role="alert" class="text-negative q-pa-md">
      {{ $t(settingError) }}
    </div>
    <EmptyState
      v-if="view.empty !== null"
      ref="emptyState"
      :empty="view.empty"
      @reset="resetToggles"
    />
    <TaskListView v-else :rows="view.rows" />
  </q-page>
</template>

<script setup lang="ts">
import { presetView } from '@tdl/domain';
import type { QInput } from 'quasar';
import { computed, nextTick, ref, watch } from 'vue';
import EmptyState from '@/components/EmptyState.vue';
import TaskListView from '@/components/TaskListView.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import { presetPageView } from '@/display/preset-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { changeSettings, resetToggleChanges } from '@/forms/setting-changes.ts';
import PlaceholderPage from '@/pages/PlaceholderPage.vue';
import { presetContent } from '@/shell/navigation.ts';
import { notices } from '@/shell/notices.ts';

// A preset on a page: its tasks on List, and a placeholder on the pages not built yet. Today and
// Upcoming are placeholders on every page until plan 2.
const props = defineProps<{ presetId: string; page: string }>();
const { state, controller } = useApp();
const device = useDevice();
const settings = useSettings();

const shown = computed(() => presetContent(props.presetId, props.page));

const view = computed(() => {
  if (shown.value.kind !== 'preset') return null;
  if (state.value.kind !== 'ready' || device.value === null) return null;
  const { preset } = shown.value;
  return presetPageView(device.value, state.value.me, preset, presetView(settings.value, preset));
});

const newTask = ref('');
const newTaskError = ref<string | null>(null);
const newTaskInput = ref<QInput | null>(null);

const settingError = ref<string | null>(null);

watch(
  () => props.presetId,
  () => {
    newTask.value = '';
    newTaskError.value = null;
    settingError.value = null;
  },
);

// With nothing here, the next step is adding a task: on opening such a preset, or emptying one.
watch(
  [
    () => props.presetId,
    () => view.value?.empty?.kind === 'nothing' && view.value.addToListId !== null,
  ],
  async ([, ready]) => {
    if (!ready) return;
    await nextTick();
    newTaskInput.value?.focus();
  },
  { immediate: true },
);

// When the toggles come to hide every task (e.g. the last one is completed while completed tasks
// are hidden), the list goes, and with it any focus in it: focus moves to Reset instead.
const emptyState = ref<InstanceType<typeof EmptyState> | null>(null);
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

async function addTask(): Promise<void> {
  const listId = view.value?.addToListId ?? null;
  const current = state.value;
  if (current.kind !== 'ready' || listId === null) return;
  const title = newTask.value;
  const result = await current.undo.edit(notices.taskCreated(title.trim()), (options) =>
    current.replica.createTask(listId, title, '', options),
  );
  if (!result.ok) {
    newTaskError.value = errorKey(result.errors[0]?.code ?? 'unknown');
    return;
  }
  newTaskError.value = null;
  // Keep anything typed while the task was being added.
  if (newTask.value === title) newTask.value = '';
}

/** Shows completed and blocked tasks again, as by default. */
async function resetToggles(): Promise<void> {
  if (shown.value.kind !== 'preset') return;
  settingError.value = await changeSettings(controller, resetToggleChanges(shown.value.preset));
}
</script>
