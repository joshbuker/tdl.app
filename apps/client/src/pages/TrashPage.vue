<template>
  <q-page padding>
    <div class="row no-wrap items-center q-gutter-x-sm">
      <h1 class="text-h5 q-my-none col">{{ $t('trash.title') }}</h1>
      <!-- Phones: ⋮ holds Empty Trash, and Select items (the alternative to long-pressing a row). -->
      <q-btn
        v-if="phone && view !== null && !view.empty"
        flat
        round
        dense
        icon="more_vert"
        :aria-label="$t('trash.more')"
      >
        <q-menu>
          <q-list>
            <q-item v-close-popup clickable role="menuitem" @click="selecting = true">
              <q-item-section>{{ $t('trash.select') }}</q-item-section>
            </q-item>
            <q-item
              v-close-popup
              clickable
              role="menuitem"
              :disable="view.ownCount === 0"
              :class="`text-${danger}`"
              @click="askEmpty"
            >
              <q-item-section>{{ $t('trash.emptyTrash') }}</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </q-btn>
      <q-btn
        v-else-if="view !== null && !view.empty"
        outline
        dense
        no-caps
        :color="danger"
        padding="2px 10px"
        :disable="view.ownCount === 0"
        :label="$t('trash.emptyTrash')"
        @click="askEmpty"
      />
    </div>
    <div v-if="error !== null" role="alert" :class="`text-${danger}`" class="q-mt-sm">
      {{ $t(error) }}
    </div>

    <p v-if="view === null || view.empty" class="q-mt-md">{{ $t('trash.empty') }}</p>
    <template v-else>
      <p v-if="!phone" class="text-caption q-mt-xs q-mb-sm">
        {{ $t('trash.hint', { count: view.ownCount }, view.ownCount) }}
      </p>

      <div
        v-if="selected.length > 0 || (phone && selecting)"
        class="row no-wrap items-center q-gutter-x-sm q-px-sm q-py-xs q-my-sm rounded-borders bg-selection"
        role="toolbar"
        :aria-label="$t('trash.selected', { count: selected.length })"
      >
        <b class="col">{{ $t('trash.selected', { count: selected.length }) }}</b>
        <q-btn
          outline
          dense
          no-caps
          padding="2px 10px"
          :label="$t('trash.restore')"
          :disable="selected.length === 0"
          @click="restoreSelected"
        />
        <q-btn
          outline
          dense
          no-caps
          :color="danger"
          padding="2px 10px"
          :label="$t('trash.deletePermanently')"
          :disable="selected.length === 0"
          @click="askDelete(selected)"
        />
        <q-btn
          flat
          round
          dense
          icon="close"
          :aria-label="$t('trash.clearSelection')"
          @click="clearSelection"
        />
      </div>

      <section
        v-for="group in view.groups"
        :key="group.key"
        :aria-labelledby="`trash-${group.key}`"
      >
        <h2 :id="`trash-${group.key}`" class="text-caption text-uppercase q-mt-md q-mb-none">
          {{ $t(`trash.groups.${group.key}`) }}
        </h2>
        <q-list separator>
          <template v-for="row in group.rows" :key="rowKey(row)">
            <q-item
              v-touch-hold="() => startSelecting(row)"
              :class="row.restorable ? '' : dimmed"
              :active="selectedKeys.has(rowKey(row))"
              class="q-px-xs"
            >
              <q-item-section v-if="showCheckboxes" side>
                <q-checkbox
                  v-if="row.selectable"
                  :model-value="selectedKeys.has(rowKey(row))"
                  :aria-label="$t('trash.selectTitle', { title: row.title })"
                  @update:model-value="toggle(row)"
                />
                <!-- Keeps the titles in line where a row can't be selected. -->
                <div v-else class="checkbox-space" />
              </q-item-section>
              <q-item-section>
                <q-item-label class="row no-wrap items-center">
                  <q-btn
                    v-if="row.kind === 'list'"
                    flat
                    round
                    dense
                    size="sm"
                    :icon="expanded.has(row.id) ? 'expand_more' : 'chevron_right'"
                    :aria-label="$t('trash.tasksOf', { title: row.title })"
                    :aria-expanded="expanded.has(row.id) ? 'true' : 'false'"
                    @click="toggleExpanded(row.id)"
                  />
                  <!-- A task's title opens it, read-only (phones have no ⋮ → Open). Not while
                  selecting on a phone, where a tap is for the checkboxes. -->
                  <router-link
                    v-if="row.kind === 'task' && !(phone && selecting)"
                    :to="taskLink(row.id)"
                    class="title-link ellipsis"
                    >{{ row.title }}</router-link
                  >
                  <span
                    v-else
                    :class="{ 'text-weight-bold': row.kind === 'list' }"
                    class="ellipsis"
                    >{{ row.title }}</span
                  >
                  <q-badge
                    v-if="row.kind === 'list' && !phone"
                    outline
                    :color="$q.dark.isActive ? 'grey-5' : 'grey-8'"
                    class="q-ml-sm"
                  >
                    {{ $t('trash.list', { count: row.taskCount ?? 0 }, row.taskCount ?? 0) }}
                  </q-badge>
                  <span v-else-if="row.kind === 'list'" class="q-ml-xs">
                    {{ $t('trash.listShort', { count: row.taskCount ?? 0 }) }}
                  </span>
                </q-item-label>
                <q-item-label caption :class="row.restorable ? '' : dimmed">
                  {{ caption(row) }}
                  <span v-if="phone" :class="daysClass(row)">
                    {{ $t('trash.daysLeftShort', { count: row.daysLeft }) }}
                  </span>
                </q-item-label>
                <span v-if="row.whyNotKey !== null" class="visually-hidden">{{
                  $t(row.whyNotKey)
                }}</span>
              </q-item-section>
              <q-item-section v-if="!phone" side>
                <span class="text-caption" :class="daysClass(row)">
                  {{ $t('trash.daysLeft', { count: row.daysLeft }, row.daysLeft) }}
                </span>
              </q-item-section>
              <q-item-section v-if="row.restorable" side>
                <div class="row no-wrap items-center">
                  <q-btn
                    outline
                    dense
                    no-caps
                    padding="2px 10px"
                    :label="
                      row.kind === 'list' && !phone ? $t('trash.restoreList') : $t('trash.restore')
                    "
                    :aria-label="
                      row.kind === 'list' && !phone
                        ? $t('trash.restoreListTitle', { title: row.title })
                        : $t('trash.restoreTitle', { title: row.title })
                    "
                    @click="restoreRow(row)"
                  />
                </div>
              </q-item-section>
              <!-- Desktop: Open for a task, Delete permanently for what the user may restore. -->
              <q-item-section v-if="!phone && (row.kind === 'task' || row.restorable)" side>
                <q-btn
                  flat
                  round
                  dense
                  icon="more_vert"
                  :aria-label="$t('trash.moreFor', { title: row.title })"
                >
                  <q-menu>
                    <q-list>
                      <q-item
                        v-if="row.kind === 'task'"
                        v-close-popup
                        clickable
                        role="menuitem"
                        :to="taskLink(row.id)"
                      >
                        <q-item-section>{{ $t('trash.open') }}</q-item-section>
                      </q-item>
                      <q-item
                        v-if="row.restorable"
                        v-close-popup
                        clickable
                        role="menuitem"
                        :class="`text-${danger}`"
                        @click="askDelete([{ type: row.kind, id: row.id }])"
                      >
                        <q-item-section>{{ $t('trash.deletePermanently') }}</q-item-section>
                      </q-item>
                    </q-list>
                  </q-menu>
                </q-btn>
              </q-item-section>
            </q-item>
            <template v-if="row.kind === 'list' && expanded.has(row.id)">
              <q-item
                v-for="child in row.children"
                :key="rowKey(child)"
                :class="child.restorable ? '' : dimmed"
                :inset-level="phone ? 0.5 : 1"
                class="q-px-xs"
              >
                <q-item-section>
                  <q-item-label>
                    <router-link :to="taskLink(child.id)" class="title-link">{{
                      child.title
                    }}</router-link>
                  </q-item-label>
                  <q-item-label caption :class="child.restorable ? '' : dimmed">
                    {{ $t('trash.restoresList', { list: row.title }) }}
                  </q-item-label>
                  <span v-if="child.whyNotKey !== null" class="visually-hidden">{{
                    $t(child.whyNotKey)
                  }}</span>
                </q-item-section>
                <q-item-section v-if="child.restorable" side>
                  <q-btn
                    outline
                    dense
                    no-caps
                    padding="2px 10px"
                    :label="$t('trash.restore')"
                    :aria-label="$t('trash.restoreTitle', { title: child.title })"
                    @click="restoreRow(child, row.title)"
                  />
                </q-item-section>
                <q-item-section v-if="!phone" side>
                  <q-btn
                    flat
                    round
                    dense
                    icon="more_vert"
                    :aria-label="$t('trash.moreFor', { title: child.title })"
                  >
                    <q-menu>
                      <q-list>
                        <q-item v-close-popup clickable role="menuitem" :to="taskLink(child.id)">
                          <q-item-section>{{ $t('trash.open') }}</q-item-section>
                        </q-item>
                      </q-list>
                    </q-menu>
                  </q-btn>
                </q-item-section>
              </q-item>
            </template>
          </template>
        </q-list>
      </section>
    </template>

    <q-dialog v-model="confirmShown" aria-labelledby="trash-confirm">
      <q-card style="max-width: 420px">
        <q-card-section id="trash-confirm">{{ confirmText }}</q-card-section>
        <q-card-actions align="right">
          <q-btn v-close-popup flat no-caps :label="$t('trash.cancel')" />
          <q-btn
            unelevated
            no-caps
            color="negative"
            :label="
              confirming?.kind === 'empty' ? $t('trash.emptyTrash') : $t('trash.deletePermanently')
            "
            @click="deleteConfirmed"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup lang="ts">
import type { Validated } from '@tdl/domain';
import { useQuasar } from 'quasar';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, type RouteLocationRaw } from 'vue-router';
import { useApp, usePeople, useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import { useNotices } from '@/composables/useNotices.ts';
import {
  rowKey,
  selectedItems,
  trashPageView,
  type TrashItemRef,
  type TrashRow,
} from '@/display/trash-display.ts';
import { weekStartOf } from '@/display/week-start.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { openedState, withDialog } from '@/shell/dialogs.ts';
import { notices } from '@/shell/notices.ts';

// The Trash (Delete a task spec; Trash wireframe): what's trashed, newest first by when, with
// Restore; several selected to restore or delete for good together; Empty Trash for what the
// user deleted. Restoring isn't held for Undo; deleting for good asks first.

/** Days left turn amber in the last week. */
const LOW_DAYS = 7;

const { state } = useApp();
const route = useRoute();
const people = usePeople();
const settings = useSettings();
const { now, timeZone } = useClock();
const { locale, t } = useI18n();
const $q = useQuasar();
const showNotice = useNotices();
const phone = computed(() => $q.screen.lt.sm);
// Text colours that keep 4.5:1 on each theme's page and the selection bar: Quasar's `negative`
// and `warning` are too dark and too light respectively on the dark and light pages.
const danger = computed(() => ($q.dark.isActive ? 'red-3' : 'negative'));
// Dimmed rows (items the user can't restore) are greyer than the rest, and still keep 4.5:1 for
// the title and caption (measured in the Task 9 fix report).
const dimmed = computed(() => ($q.dark.isActive ? 'text-grey-6' : 'text-grey-8'));
const lowDays = computed(() => ($q.dark.isActive ? 'text-warning' : 'text-deep-orange-10'));

// Read from `state` directly: it is triggered in place when the replica changes.
const view = computed(() => {
  if (state.value.kind !== 'ready') return null;
  return trashPageView(state.value.replica.state(), state.value.me, people.value, {
    now: now.value,
    timeZone: timeZone.value,
    weekStart: weekStartOf(settings.value.weekStart, locale.value),
  });
});

const error = ref<string | null>(null);
const expanded = ref(new Set<string>());
const selectedKeys = ref(new Set<string>());
/** On phones, checkboxes show once selecting starts (long-press, or Select items in ⋮). */
const selecting = ref(false);
const showCheckboxes = computed(() => !phone.value || selecting.value);
const selected = computed(() =>
  view.value === null ? [] : selectedItems(view.value, selectedKeys.value),
);

/** Days left: dimmed on a dimmed row, amber in the last week, else the caption's colour. */
function daysClass(row: TrashRow): string {
  if (!row.restorable) return dimmed.value;
  return row.daysLeft <= LOW_DAYS ? lowDays.value : '';
}

function caption(row: TrashRow): string {
  const who = 'key' in row.trashedBy ? t(row.trashedBy.key) : row.trashedBy.text;
  const by = phone.value ? who : t('trash.deletedBy', { who });
  return row.listTitle === undefined ? by : `${row.listTitle} · ${by}`;
}

function toggle(row: TrashRow): void {
  const keys = new Set(selectedKeys.value);
  const key = rowKey(row);
  if (keys.has(key)) keys.delete(key);
  else keys.add(key);
  selectedKeys.value = keys;
}

function startSelecting(row: TrashRow): void {
  if (!phone.value || !row.selectable) return;
  selecting.value = true;
  if (!selectedKeys.value.has(rowKey(row))) toggle(row);
}

/** A trashed task's link: its detail, read-only, over the Trash. */
function taskLink(taskId: string): RouteLocationRaw {
  return { query: withDialog(route.query, { kind: 'task', taskId }), state: openedState() };
}

function clearSelection(): void {
  selectedKeys.value = new Set();
  selecting.value = false;
}

function toggleExpanded(listId: string): void {
  const ids = new Set(expanded.value);
  if (ids.has(listId)) ids.delete(listId);
  else ids.add(listId);
  expanded.value = ids;
}

/** Runs `action` on each item; the first refusal is shown. Returns how many succeeded. */
async function eachItem(
  items: TrashItemRef[],
  action: (item: TrashItemRef) => Promise<Validated<void>>,
): Promise<number> {
  let done = 0;
  error.value = null;
  for (const item of items) {
    const result = await action(item);
    if (result.ok) done += 1;
    else error.value ??= errorKey(result.errors[0]?.code ?? 'unknown');
  }
  return done;
}

async function restore(items: TrashItemRef[]): Promise<number> {
  if (state.value.kind !== 'ready') return 0;
  const { replica } = state.value;
  return eachItem(items, (item) =>
    item.type === 'list' ? replica.restoreList(item.id) : replica.restoreTask(item.id),
  );
}

/**
 * Restores a row. A task under its trashed list (`listTitle`) restores the list (see
 * `Replica.restoreTask`), and the notice says so.
 */
async function restoreRow(row: TrashRow, listTitle?: string): Promise<void> {
  if ((await restore([{ type: row.kind, id: row.id }])) !== 1) return;
  showNotice.plain(
    listTitle === undefined
      ? notices.restored(row.title)
      : notices.restoredWithList(row.title, listTitle),
  );
}

async function restoreSelected(): Promise<void> {
  const items = selected.value;
  const done = await restore(items);
  clearSelection();
  if (done > 0) showNotice.plain(notices.restoredCount(done));
}

/** What the confirmation is for: the selected items or one row's, or Empty Trash. */
const confirming = ref<{ kind: 'delete' | 'empty'; items: TrashItemRef[] } | null>(null);
const confirmShown = computed({
  get: () => confirming.value !== null,
  set: (shown) => {
    if (!shown) confirming.value = null;
  },
});
const confirmText = computed(() => {
  const current = confirming.value;
  if (current === null) return '';
  const count = current.items.length;
  return current.kind === 'empty'
    ? t('trash.confirmEmpty', { count }, count)
    : t('trash.confirmDelete', { count }, count);
});

function askDelete(items: TrashItemRef[]): void {
  if (items.length > 0) confirming.value = { kind: 'delete', items: [...items] };
}

function askEmpty(): void {
  if (view.value !== null && view.value.ownCount > 0) {
    confirming.value = { kind: 'empty', items: view.value.ownItems };
  }
}

async function deleteConfirmed(): Promise<void> {
  const current = confirming.value;
  confirming.value = null;
  if (current === null || state.value.kind !== 'ready') return;
  const { replica } = state.value;
  if (current.kind === 'delete') clearSelection();
  await eachItem(current.items, (item) => replica.deletePermanently(item));
}
</script>

<style scoped>
.title-link {
  color: inherit;
  text-decoration: none;
}

.title-link:hover,
.title-link:focus-visible {
  text-decoration: underline;
}

.checkbox-space {
  width: 40px;
}

.bg-selection {
  background: rgb(10 132 255 / 15%);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
