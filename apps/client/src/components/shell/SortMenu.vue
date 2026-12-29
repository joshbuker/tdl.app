<template>
  <!-- The Sort menu: a popover on wide screens, a sheet from the bottom on phones. A tap applies at
  once, and it stays open. As it closes, Quasar gives focus back to what opened it. -->
  <component
    :is="phone ? QDialog : QMenu"
    v-model="shown"
    v-bind="
      phone
        ? { position: 'bottom', 'aria-label': $t('sorts.title') }
        : {
            target,
            noParentEvent: true,
            anchor: 'bottom right',
            self: 'top right',
            offset: [0, 4],
            role: 'dialog',
            'aria-label': $t('sorts.title'),
          }
    "
  >
    <q-card ref="card" class="column no-wrap" :class="phone ? 'full-width' : 'popover'">
      <q-card-section v-if="phone" class="text-subtitle1 q-pb-none" aria-hidden="true">
        {{ $t('sorts.title') }}
      </q-card-section>
      <div class="sorts scroll">
        <!-- This and the rows take focus only from a button that has gone (focusAfter). -->
        <div v-if="view.rows.length === 0" class="heading muted" tabindex="-1" data-focus="empty">
          {{ $t(view.emptyText.key) }}
        </div>
        <template v-else>
          <div class="heading muted" aria-hidden="true">{{ $t('sorts.sortedBy') }}</div>
          <!-- Safari takes a list without markers for no list, unless it's told. -->
          <ol role="list" class="sorted" :aria-label="$t('sorts.sortedBy')">
            <li
              v-for="(row, index) in view.rows"
              :key="row.by"
              :data-sort="row.by"
              data-focus="row"
              tabindex="-1"
              :aria-label="
                $t('sorts.place', {
                  sort: $t(row.label.key),
                  place: index + 1,
                  count: view.rows.length,
                })
              "
              class="sort row no-wrap items-center"
            >
              <span class="number muted" aria-hidden="true">{{ index + 1 }}</span>
              <div class="what">
                <div>{{ $t(row.label.key) }}</div>
                <q-btn
                  v-if="row.direction !== null"
                  v-bind="control(row.by, 'turn')"
                  flat
                  dense
                  no-caps
                  color="primary"
                  class="turn"
                  icon-right="swap_vert"
                  :label="$t(row.direction.key)"
                  :aria-label="
                    $t('sorts.turn', {
                      sort: $t(row.label.key),
                      direction: $t(row.direction.key),
                    })
                  "
                />
              </div>
              <q-btn
                v-if="row.canMoveUp"
                v-bind="{ ...control(row.by, 'up'), ...icon }"
                icon="arrow_upward"
                :aria-label="$t('sorts.moveUp', { sort: $t(row.label.key) })"
              />
              <q-btn
                v-if="row.canMoveDown"
                v-bind="{ ...control(row.by, 'down'), ...icon }"
                icon="arrow_downward"
                :aria-label="$t('sorts.moveDown', { sort: $t(row.label.key) })"
              />
              <q-btn
                v-bind="{ ...control(row.by, 'remove'), ...icon }"
                icon="close"
                :aria-label="$t('sorts.remove', { sort: $t(row.label.key) })"
              />
            </li>
          </ol>
        </template>
        <template v-if="view.unused.length > 0">
          <div class="heading muted" aria-hidden="true">{{ offer }}</div>
          <!-- One stop for Tab: the arrow keys move through them. -->
          <q-list :dense="!phone" role="group" :aria-label="offer" @keydown="onKeydown">
            <q-item
              v-for="(sort, index) in view.unused"
              :key="sort.by"
              v-bind="control(sort.by, 'add')"
              clickable
              :dense="!phone"
              :data-sort="sort.by"
              :data-row="index"
              :tabindex="index === reachable ? 0 : -1"
              role="button"
            >
              <q-item-section side class="mark">
                <q-icon name="add" size="18px" aria-hidden="true" />
              </q-item-section>
              <q-item-section>{{ $t(sort.label.key) }}</q-item-section>
            </q-item>
          </q-list>
        </template>
      </div>
      <!-- Read out when a sort moves and focus stays on its button, which says nothing new. -->
      <div class="visually-hidden" aria-live="polite">{{ said }}</div>
      <!-- Here rather than under the header, which a phone's sheet covers. -->
      <div v-if="error !== null" role="alert" class="error text-negative">{{ $t(error) }}</div>
      <!-- A way to close it that needs no gesture or Escape key. -->
      <q-card-actions v-if="phone" align="right">
        <q-btn flat no-caps :label="$t('sorts.done')" @click="shown = false" />
      </q-card-actions>
    </q-card>
  </component>
</template>

<script setup lang="ts">
import type { PresetId, SortKey } from '@tdl/domain';
import { QDialog, QMenu, useQuasar, type QCard } from 'quasar';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSettings } from '@/composables/useApp.ts';
import { useMenuChanges } from '@/composables/useMenuChanges.ts';
import { useMenuRows } from '@/composables/useMenuRows.ts';
import {
  firstControl,
  focusAfter,
  placeSaid,
  sortMenuView,
  type SortControl,
  type SortFocus,
} from '@/display/sort-display.ts';
import {
  addSort,
  moveSort,
  removeSort,
  turnSort,
  type SettingUpdate,
} from '@/forms/setting-changes.ts';

// What it lists, and where focus goes as that changes, is in display/sort-display.ts.
const props = defineProps<{
  preset: PresetId;
  /** Stores a change, in turn. Gives why it couldn't (a translation key), or null. */
  store: (update: SettingUpdate) => Promise<string | null>;
}>();
const emit = defineEmits<{
  /** Why a change couldn't be saved, when the menu it was made in has closed since. */
  error: [key: string];
}>();

const $q = useQuasar();
const { t } = useI18n();
const settings = useSettings();
const phone = computed(() => $q.screen.lt.sm);
/** Up, down and ✕: bigger on phones, for a thumb, but not with larger text, which needs the room. */
const icon = computed(() => ({
  flat: true,
  round: true,
  dense: true,
  size: phone.value ? '14px' : 'sm',
}));
const view = computed(() => sortMenuView(settings.value, props.preset));
const offer = computed(() => t(view.value.rows.length === 0 ? 'sorts.sortBy' : 'sorts.thenBy'));

const shown = ref(false);
/** Where the sort just moved is now, for screen readers; empty when its row says so itself. */
const said = ref('');
const target = ref<HTMLElement | undefined>(undefined);
const card = ref<QCard | null>(null);
const root = (): HTMLElement | undefined => card.value?.$el as HTMLElement | undefined;

const { error, change, opened } = useMenuChanges(
  shown,
  (update) => props.store(update),
  (key) => emit('error', key),
);
const { reachable, onKeydown } = useMenuRows(root, () => view.value.unused.length);

/** Opens it at `anchor`, which gets focus back when it closes; if it's open already, closes it. */
function open(anchor: HTMLElement): void {
  if (shown.value) {
    shown.value = false;
    return;
  }
  opened();
  said.value = '';
  reachable.value = 0;
  target.value = anchor;
  // Quasar remembers what has focus as it opens; Safari gives a button none when it's pressed.
  anchor.focus();
  shown.value = true;
}

/** Closes it. Whether it was open. */
function close(): boolean {
  const was = shown.value;
  shown.value = false;
  return was;
}
defineExpose({ open, close });

const UPDATES: Record<SortControl['kind'], (preset: PresetId, by: SortKey) => SettingUpdate> = {
  add: addSort,
  remove: removeSort,
  turn: turnSort,
  up: (preset, by) => moveSort(preset, by, -1),
  down: (preset, by) => moveSort(preset, by, 1),
};

/** What every button of the menu has. The first gets focus as it opens. */
function control(by: SortKey, kind: SortControl['kind']) {
  const first = firstControl(view.value);
  return {
    'data-focus': kind,
    'data-autofocus': first?.by === by && first.kind === kind ? '' : undefined,
    onClick: () => void change(UPDATES[kind](props.preset, by)),
  };
}

/** What has focus in the menu, or null if it's elsewhere. */
function heldFocus(): { element: HTMLElement; held: SortFocus } | null {
  const element = document.activeElement?.closest<HTMLElement>('[data-focus]') ?? null;
  if (element === null || root()?.contains(element) !== true) return null;
  const by = element.closest<HTMLElement>('[data-sort]')?.dataset['sort'] ?? null;
  return { element, held: { by, kind: element.dataset['focus'] } as SortFocus };
}

function focusOn({ by, kind }: SortFocus): void {
  const found = [...(root()?.querySelectorAll<HTMLElement>(`[data-focus="${kind}"]`) ?? [])].find(
    (element) => (element.closest<HTMLElement>('[data-sort]')?.dataset['sort'] ?? null) === by,
  );
  found?.focus();
}

// A change shows once it's stored, and may take the button that has focus away, or move it, which
// loses its focus too.
watch(view, async (now, before) => {
  reachable.value = Math.min(reachable.value, Math.max(now.unused.length - 1, 0));
  const focused = heldFocus();
  if (focused === null) return;
  const next = focusAfter(before, now, focused.held);
  const moved = placeSaid(before, now, next);
  if (moved !== null) {
    said.value = t('sorts.place', {
      sort: t(moved.label.key),
      place: moved.place,
      count: moved.count,
    });
  } else if (next.kind !== 'up' && next.kind !== 'down') {
    // Not on a button that moves: there, a change that moved nothing, as when the move has reached
    // the server, would take the words away before they're read.
    said.value = '';
  }
  await nextTick();
  if (document.activeElement !== focused.element) focusOn(next);
});
</script>

<style scoped>
.popover {
  width: 320px;
}

.sorts {
  max-height: min(520px, 60vh);
  padding: 6px 0;
}

.heading {
  padding: 6px 16px 2px;
  font-size: 0.75rem;
}

.sorted {
  margin: 0;
  padding: 0;
  list-style: none;
}

.sort {
  gap: 4px;
  padding: 4px 12px 4px 16px;
}

.what {
  flex: 1 1 0;
  min-width: 0;
  padding-left: 4px;
  overflow-wrap: anywhere;
}

.sort:focus-visible,
.heading:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -2px;
}

/* As wide as the + below, so the names line up. */
.number {
  flex: none;
  min-width: 18px;
}

/* Its words line up with the sort's name. */
.turn {
  margin-left: -4px;
  min-height: 24px;
  padding: 0 4px;
  font-size: 0.75rem;
}

.turn :deep(.on-right) {
  margin-left: 4px;
  font-size: 1rem;
}

.mark {
  padding-right: 8px;
}

.error {
  flex: none;
  padding: 2px 16px 12px;
}
</style>
