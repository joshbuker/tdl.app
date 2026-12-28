<template>
  <!-- Search and the command palette, one box (Search tasks and Keyboard shortcuts specs), over any
  page: `?search=<text>` (shell/dialogs.ts). Wide screens: a centred box; phones: full
  screen, the field at the top with the keyboard up. -->
  <q-dialog
    data-back-layer="search"
    :model-value="open"
    :maximized="phone"
    no-route-dismiss
    :aria-label="$t('search.dialog')"
    @update:model-value="(value: boolean) => !value && void close()"
    @show="focusField"
  >
    <q-card class="search column no-wrap" :class="phone ? 'phone' : 'wide'">
      <div class="row items-center no-wrap q-pa-sm q-gutter-x-xs">
        <q-btn
          v-if="phone"
          flat
          round
          dense
          icon="chevron_left"
          :aria-label="$t('search.back')"
          @click="close"
        />
        <!-- The listbox pattern: focus stays here, the arrow keys move the selected option. -->
        <q-input
          ref="field"
          v-model="typed"
          class="col"
          dense
          :borderless="!phone"
          :outlined="phone"
          :rounded="phone"
          :input-class="phone ? undefined : 'text-subtitle1'"
          :placeholder="phone ? $t('search.fieldShort') : $t('search.field')"
          :aria-label="$t('search.field')"
          role="combobox"
          aria-autocomplete="list"
          :aria-expanded="String(view.rows.length > 0)"
          :aria-controls="LISTBOX"
          :aria-activedescendant="selectedRow === null ? undefined : optionId(selectedRow)"
          @keydown="onKeydown"
        >
          <template v-if="!phone" #prepend><q-icon name="search" /></template>
        </q-input>
      </div>
      <div v-if="phone" class="q-px-sm">
        <q-checkbox v-model="includeDone" dense size="sm" :label="$t('search.includeDone')" />
      </div>
      <q-separator />

      <q-list
        :id="LISTBOX"
        class="results col"
        role="listbox"
        :aria-label="$t('search.results')"
        dense
        @touchmove="dropKeyboard"
      >
        <div
          v-for="group in view.groups"
          :key="group.key"
          role="group"
          :aria-labelledby="`${LISTBOX}-${group.key}`"
        >
          <q-item-label :id="`${LISTBOX}-${group.key}`" header class="group text-overline">
            {{ $t(group.labelKey, group.labelParams ?? {}) }}
          </q-item-label>
          <q-item
            v-if="group.rows.length === 0 && group.emptyKey !== null"
            class="text-caption text-grey-6"
            role="presentation"
          >
            {{ $t(group.emptyKey) }}
          </q-item>
          <q-item
            v-for="row in group.rows"
            :id="optionId(row)"
            :key="row.key"
            clickable
            :focused="row.key === selectedRow?.key"
            :tabindex="-1"
            role="option"
            :aria-selected="String(row.key === selectedRow?.key)"
            @mousedown.prevent
            @mousemove="select(row)"
            @click="choose(row)"
          >
            <SearchResultRow :row="row" />
          </q-item>
        </div>
        <q-item v-if="view.groups.length === 0" class="text-grey-6" role="presentation">
          {{ $t('search.nothingRecent') }}
        </q-item>
      </q-list>

      <template v-if="!phone">
        <q-separator />
        <div class="row items-center no-wrap q-px-md q-gutter-x-md text-caption text-grey-6">
          <span aria-hidden="true">{{ $t('search.hintMove') }}</span>
          <span aria-hidden="true">{{ $t('search.hintOpen') }}</span>
          <span aria-hidden="true">{{ $t('search.hintClose') }}</span>
          <q-space />
          <q-checkbox v-model="includeDone" dense size="sm" :label="$t('search.includeDone')" />
        </div>
      </template>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import { useQuasar, type QInput } from 'quasar';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import SearchResultRow from '@/components/SearchResultRow.vue';
import {
  useApp,
  useDevice,
  useNavigationLists,
  useNavigationTags,
  useSettings,
} from '@/composables/useApp.ts';
import { useCommands } from '@/composables/useCommands.ts';
import { useCreateDialog } from '@/composables/useCreateDialog.ts';
import { useSearchDialog } from '@/composables/useSearchDialog.ts';
import {
  moveSelection,
  searchView,
  type SearchRow,
  type SearchTaskInfo,
} from '@/display/search-display.ts';
import { rememberedPath } from '@/shell/navigation.ts';

// Mounted once in the layout. What it shows comes from display/search-display.ts; the commands
// from composables/useCommands.ts; its place in the history from composables/useSearchDialog.ts.
const { state, controller } = useApp();
const device = useDevice();
const settings = useSettings();
const lists = useNavigationLists();
const tags = useNavigationTags();
const route = useRoute();
const router = useRouter();
const $q = useQuasar();
const { t } = useI18n();
const phone = computed(() => $q.screen.lt.sm);
const createDialog = useCreateDialog();
const {
  open,
  text,
  overTaskId,
  close: closeSearch,
  keepText,
  chooseTask,
} = useSearchDialog(router, route);
const { commands, runOf, run } = useCommands(overTaskId);

const LISTBOX = 'search-results';
/** Tasks shown for what's typed. */
const TASK_LIMIT = 50;
/** How long typing pauses before the text goes into the address. */
const KEEP_TEXT_MS = 300;

// What's typed: shown and searched at once; written to the address once typing pauses.
const typed = ref('');
const includeDone = ref(false);
let keepTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  open,
  (isOpen) => {
    if (isOpen) typed.value = text.value;
  },
  { immediate: true },
);
watch(typed, (value) => {
  clearTimeout(keepTimer);
  keepTimer = setTimeout(() => void keepText(value), KEEP_TEXT_MS);
});

async function flushText(): Promise<void> {
  clearTimeout(keepTimer);
  await keepText(typed.value);
}

const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));
// Recomputed as the text changes, and on every change the controller announces: tasks changing,
// and the search index finishing a large batch (searches made before then scan titles only).
const hits = computed(() => {
  void state.value;
  return ready.value === null
    ? []
    : ready.value.search.search(typed.value, {
        includeDone: includeDone.value,
        limit: TASK_LIMIT,
      });
});
const recent = computed(() => {
  void state.value;
  return controller.recent();
});

function taskInfo(id: Id): SearchTaskInfo | null {
  const task = device.value?.tasks.get(id);
  if (task === undefined || ready.value === null) return null;
  const listTitle =
    task.listId === ready.value.me.defaultListId
      ? t('presets.inbox')
      : (device.value?.lists.get(task.listId)?.title ?? null);
  return { title: task.title, listTitle, done: task.completedAt !== null };
}

const view = computed(() =>
  searchView(
    typed.value,
    hits.value,
    lists.value,
    tags.value,
    commands.value,
    recent.value,
    phone.value,
    taskInfo,
  ),
);

// The selected option: the first, whenever the results change.
const selected = ref(0);
watch(
  () => view.value.rows.map((row) => row.key).join(),
  () => {
    selected.value = 0;
  },
);
const selectedRow = computed(() => view.value.rows[selected.value] ?? null);

function optionId(row: SearchRow): string {
  return `${LISTBOX}-${row.key.replace(/[^\w-]/g, '-')}`;
}

function select(row: SearchRow): void {
  const index = view.value.rows.findIndex((other) => other.key === row.key);
  if (index !== -1) selected.value = index;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  const next = moveSelection(selected.value, view.value.rows.length, event.key);
  if (next !== null) {
    event.preventDefault();
    selected.value = next;
    const row = view.value.rows[next];
    if (row !== undefined) {
      document.getElementById(optionId(row))?.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    if (selectedRow.value !== null) void choose(selectedRow.value);
    return;
  }
  // Ctrl+K (Cmd+K) in the box: it's open already, and the browser's own use of it would take focus.
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') event.preventDefault();
}

const field = ref<QInput | null>(null);

function focusField(): void {
  field.value?.focus();
}

/** On phones, scrolling the results drops the keyboard, to show more of them. */
function dropKeyboard(): void {
  if (phone.value) field.value?.blur();
}

async function close(): Promise<void> {
  clearTimeout(keepTimer);
  await closeSearch();
}

/** A task opens in task detail, with the text kept, so Back returns to this search. */
async function choose(row: SearchRow): Promise<void> {
  switch (row.kind) {
    case 'task':
      await flushText();
      await chooseTask(row.taskId);
      return;
    case 'list':
    case 'tag':
      await close();
      await router.push(rememberedPath(row.presetId, settings.value));
      return;
    case 'addTask': {
      const effect = runOf('create:task');
      await close();
      if (effect?.kind !== 'addTask') return;
      createDialog.open({
        kind: 'plain',
        presetListId: effect.presetListId,
        presetTagId: effect.presetTagId,
        title: row.text,
      });
      void controller.noteRecentCommand('create:task').catch((error: unknown) => {
        console.error(error);
      });
      return;
    }
    case 'command': {
      const effect = runOf(row.commandId);
      if (effect === null) return;
      // Search tasks: this box, cleared.
      if (effect.kind === 'search') {
        typed.value = '';
        focusField();
        return;
      }
      await close();
      await run(row.commandId, effect);
      return;
    }
  }
}
</script>

<style scoped>
.search.wide {
  width: 560px;
  max-width: 90vw;
  max-height: 70vh;
}

.results {
  overflow-y: auto;
}

.group {
  padding-top: 8px;
  padding-bottom: 2px;
}
</style>
