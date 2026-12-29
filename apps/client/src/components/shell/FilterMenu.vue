<template>
  <!-- A quick filter's menu, as the tag picker: a popover on wide screens, a sheet from the bottom
  on phones. A tap applies at once. Another filter's menu is another popover, so it's keyed. The row
  gives focus back as it closes (`closing`): Quasar would do so again later, over the next menu. -->
  <component
    :is="phone ? QDialog : QMenu"
    :key="phone ? 'sheet' : kind"
    v-model="shown"
    v-bind="
      phone
        ? { position: 'bottom', 'aria-label': name }
        : { target, noParentEvent: true, offset: [0, 4], role: 'dialog', 'aria-label': name }
    "
    no-refocus
    @before-hide="emit('closing', kind)"
  >
    <q-card
      ref="card"
      class="filter-menu column no-wrap"
      :class="phone ? 'full-width' : 'popover'"
      @keydown="onKeydown"
    >
      <q-card-section v-if="phone" class="text-subtitle1 q-pb-none" aria-hidden="true">
        {{ title }}
      </q-card-section>
      <!-- In a box of its own: a card takes the side borders off what is directly in it. -->
      <div v-if="kind === 'tags'" class="modes">
        <SegmentedChoice
          v-model="tagMode"
          class="full-width"
          :label="$t('quickFilters.whichTags')"
          :options="tagModes"
        />
      </div>
      <q-list :dense="!phone" role="group" :aria-label="title" class="rows scroll">
        <!-- One stop for Tab: the arrow keys move through the rows. -->
        <q-item
          v-for="(row, index) in rows"
          :key="row.key"
          clickable
          :dense="!phone"
          :data-row="index"
          :data-autofocus="index === 0 ? '' : undefined"
          :tabindex="index === reachable ? 0 : -1"
          :role="row.ticks ? 'checkbox' : 'button'"
          :aria-checked="row.ticks ? String(row.on) : undefined"
          :aria-pressed="row.ticks || row.on === null ? undefined : String(row.on)"
          @click="row.act"
        >
          <q-item-section v-if="row.on !== null" side class="mark">
            <q-icon
              :name="row.ticks ? (row.on ? 'check_box' : 'check_box_outline_blank') : 'check'"
              :color="row.on ? 'primary' : undefined"
              :class="{ invisible: !row.ticks && !row.on }"
              size="20px"
              aria-hidden="true"
            />
          </q-item-section>
          <q-item-section v-if="row.icon !== undefined" side class="mark">
            <q-icon
              :name="row.icon.name"
              :style="{ color: row.icon.color }"
              size="18px"
              aria-hidden="true"
            />
          </q-item-section>
          <q-item-section class="title">{{ row.title }}</q-item-section>
        </q-item>
      </q-list>
      <q-input
        v-if="kind === 'fits'"
        ref="lengthBox"
        v-model="typed"
        class="other"
        dense
        outlined
        autocomplete="off"
        enterkeyhint="done"
        hide-bottom-space
        :error="lengthInvalid"
        :error-message="$t('quickFilters.lengthInvalid')"
        :placeholder="$t('quickFilters.otherLength')"
        :aria-label="$t('quickFilters.otherLength')"
        @update:model-value="lengthInvalid = false"
        @keydown.enter.prevent="onLength"
      />
      <!-- Here rather than under the header, which a phone's sheet covers. -->
      <div v-if="error !== null" role="alert" class="error text-negative">{{ $t(error) }}</div>
      <!-- A way to close it that needs no gesture or Escape key. -->
      <q-card-actions v-if="phone" align="right">
        <q-btn flat no-caps :label="$t('quickFilters.done')" @click="onDone" />
      </q-card-actions>
    </q-card>
  </component>
</template>

<script setup lang="ts">
import {
  parseLength,
  presetView,
  type DeadlineFilter,
  type FilterKind,
  type Id,
  type PresetId,
} from '@tdl/domain';
import { QDialog, QMenu, useQuasar, type QCard, type QInput } from 'quasar';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import SegmentedChoice from '@/components/SegmentedChoice.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import { renderText } from '@/display/date-text.ts';
import {
  deadlineFilterRows,
  fitsFilterRows,
  listFilterRows,
  TAG_MODES,
  tagFilterRows,
  type TagMode,
} from '@/display/filter-display.ts';
import {
  tagModeUpdate,
  tagToggleUpdate,
  toggleListFilter,
  toggleUntagged,
  viewUpdate,
  type SettingUpdate,
} from '@/forms/setting-changes.ts';
import { movePick } from '@/forms/tag-picker.ts';

// `open` shows it for one filter, or for "+ Filter" (`more`), which only leads to another's menu.
const props = defineProps<{
  preset: PresetId;
  /** What "+ Filter" offers. */
  more: readonly FilterKind[];
  /** Stores a change, in turn. Gives why it couldn't (a translation key), or null. */
  store: (update: SettingUpdate) => Promise<string | null>;
}>();
const emit = defineEmits<{
  /** A filter was picked under "+ Filter": open its menu. */
  pick: [kind: FilterKind];
  closing: [kind: FilterKind | 'more'];
  /** Why a change couldn't be saved, when the menu it was made in has closed since. */
  error: [key: string];
}>();

const $q = useQuasar();
const { t } = useI18n();
const { state } = useApp();
const device = useDevice();
const settings = useSettings();
const phone = computed(() => $q.screen.lt.sm);

const shown = ref(false);
const kind = ref<FilterKind | 'more'>('list');
const target = ref<HTMLElement | undefined>(undefined);
const card = ref<QCard | null>(null);

/** Counts the times it was opened, to tell whether it's still the menu a tap was made in. */
let openings = 0;

/** Opens it at `anchor`; if it's open there already, closes it. */
function open(anchor: HTMLElement, opened: FilterKind | 'more'): void {
  if (shown.value && kind.value === opened) {
    shown.value = false;
    return;
  }
  // On phones "+ Filter" and the menu it leads to are the same sheet, so focus is moved here.
  const swapped = shown.value && phone.value;
  openings += 1;
  kind.value = opened;
  target.value = anchor;
  reachable.value = 0;
  typed.value = '';
  lengthInvalid.value = false;
  error.value = null;
  pickedMode.value = storedMode.value ?? 'any';
  shown.value = true;
  if (swapped) void nextTick(() => focusRow(0));
}
defineExpose({ open });

const title = computed(() =>
  kind.value === 'more' ? t('quickFilters.more') : t(`quickFilters.${kind.value}`),
);
const name = computed(() =>
  kind.value === 'more'
    ? t('quickFilters.addFilter')
    : t('quickFilters.chipName', { label: title.value }),
);

/** Why the last change couldn't be saved (a translation key). */
const error = ref<string | null>(null);

/** Stores a change, saying here why if it can't be. Whether it was stored. */
async function change(update: SettingUpdate): Promise<boolean> {
  const opening = openings;
  error.value = null;
  const refused = await props.store(update);
  if (refused === null) return true;
  if (shown.value && opening === openings) error.value = refused;
  else emit('error', refused);
  return false;
}

interface Row {
  key: string;
  title: string;
  /** Lists and tags are checkboxes; the others are one choice, which a second tap turns off. */
  ticks: boolean;
  /** Null for a row that only leads elsewhere. */
  on: boolean | null;
  icon?: { name: string; color: string };
  act: () => void;
}

const rows = computed((): Row[] => {
  if (state.value.kind !== 'ready' || device.value === null) return [];
  switch (kind.value) {
    case 'more':
      return props.more.map((other) => ({
        key: other,
        title: t(`quickFilters.${other}`),
        ticks: false,
        on: null,
        act: () => emit('pick', other),
      }));
    case 'list':
      return listFilterRows(device.value, settings.value, state.value.me, props.preset).map(
        (list) => ({
          key: list.id,
          title: list.title,
          ticks: true,
          on: list.ticked,
          icon: { name: list.icon, color: list.color },
          act: () => toggleList(list.id),
        }),
      );
    case 'tags':
      return [
        {
          key: 'untagged',
          title: t('quickFilters.noTags'),
          ticks: true,
          on: filterTags.value?.mode === 'untagged',
          act: () =>
            void change(
              viewUpdate(props.preset, 'filterTags', ({ filterTags }) =>
                toggleUntagged(filterTags),
              ),
            ),
        },
        ...tagFilterRows(device.value, settings.value, props.preset).map((tag) => ({
          key: tag.ids.join(),
          title: tag.title,
          ticks: true,
          on: tag.ticked,
          icon: { name: tag.icon, color: tag.color },
          act: () => toggleTag(tag.ids),
        })),
      ];
    case 'deadline':
      return deadlineFilterRows(settings.value, props.preset).map((row) => ({
        key: row.value,
        title: t(row.label.key),
        ticks: false,
        on: row.chosen,
        act: () => void chooseDeadline(row.chosen ? null : row.value),
      }));
    case 'fits':
      return fitsFilterRows(settings.value, props.preset).map((row) => ({
        key: row.value,
        title: renderText(t, row.label),
        ticks: false,
        on: row.chosen,
        act: () => void chooseLength(row.chosen ? null : row.value),
      }));
  }
});

function toggleList(id: Id): void {
  void change(
    viewUpdate(props.preset, 'filterLists', (view) => toggleListFilter(view.filterLists, id)),
  );
}

// Tags. With none ticked, Any, All or None isn't stored anywhere yet: the one picked waits here
// for the first tick.
const filterTags = computed(() => presetView(settings.value, props.preset).filterTags);
const storedMode = computed((): TagMode | null => {
  const mode = filterTags.value?.mode;
  return mode === undefined || mode === 'untagged' ? null : mode;
});
const pickedMode = ref<TagMode>('any');
const tagModes = computed(() =>
  TAG_MODES.map((value) => ({ value, label: t(`quickFilters.tagModes.${value}`) })),
);
const tagMode = computed({
  get: () => storedMode.value ?? pickedMode.value,
  set: (mode: TagMode) => {
    pickedMode.value = mode;
    void change(tagModeUpdate(props.preset, mode));
  },
});

function toggleTag(ids: readonly Id[]): void {
  void change(tagToggleUpdate(props.preset, ids, pickedMode.value));
}

// One choice closes the menu, once it's stored: so its chip is there to take focus. Until it has
// closed, a second tap would turn the choice off again, so only the first counts.
let chosenIn: number | null = null;

async function choose(update: SettingUpdate): Promise<void> {
  const opening = openings;
  if (chosenIn === opening) return;
  chosenIn = opening;
  const stored = await change(update);
  // Another menu opened meanwhile stays as it is.
  if (opening !== openings) return;
  if (stored) shown.value = false;
  else chosenIn = null;
}

const chooseDeadline = (value: DeadlineFilter | null): Promise<void> =>
  choose(viewUpdate(props.preset, 'filterDeadline', () => value));

const chooseLength = (value: string | null): Promise<void> =>
  choose(viewUpdate(props.preset, 'filterFits', () => value));

const typed = ref('');
const lengthInvalid = ref(false);
const lengthBox = ref<QInput | null>(null);

/** Applies the length typed, or says why it can't. */
function applyTyped(): void {
  const length = parseLength(typed.value);
  if (length !== null) {
    void chooseLength(length);
    return;
  }
  lengthInvalid.value = true;
  lengthBox.value?.focus();
}

function onLength(event: KeyboardEvent): void {
  if (!event.isComposing && typed.value.trim() !== '') applyTyped();
}

/** Done applies a length still in the box, as Enter does; closing any other way drops it. */
function onDone(): void {
  if (kind.value === 'fits' && typed.value.trim() !== '') applyTyped();
  else shown.value = false;
}

// Moving through the rows. Tab goes to the row focus was on last.
const reachable = ref(0);

function focusRow(index: number): void {
  (card.value?.$el as HTMLElement | undefined)
    ?.querySelector<HTMLElement>(`[data-row="${index}"]`)
    ?.focus();
}

// Rows can go while it's open (a list deleted elsewhere). Focus stays on its row, or, if that has
// gone, moves to the one now in its place; Tab always has a row to go to.
watch(rows, async (now) => {
  const menu = card.value?.$el as HTMLElement | undefined;
  const held = document.activeElement?.closest<HTMLElement>('[data-row]') ?? null;
  const last = Math.max(now.length - 1, 0);
  reachable.value = Math.min(reachable.value, last);
  if (held === null || menu?.contains(held) !== true) return;
  await nextTick();
  if (held.isConnected) reachable.value = Number(held.dataset['row']);
  else focusRow(reachable.value);
});

function onKeydown(event: KeyboardEvent): void {
  const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
  if (row === null) return;
  const next = movePick(Number(row.dataset['row']), rows.value.length, event.key);
  if (next === null) return;
  event.preventDefault();
  reachable.value = Math.max(next, 0);
  void nextTick(() => focusRow(reachable.value));
}
</script>

<style scoped>
.popover {
  width: 250px;
}

.modes {
  flex: none;
  padding: 10px 12px 4px;
}

.rows {
  max-height: min(360px, 50vh);
  padding: 6px 0;
}

.mark {
  padding-right: 8px;
}

.title {
  overflow-wrap: anywhere;
}

.other {
  flex: none;
  padding: 2px 12px 12px;
}
.error {
  flex: none;
  padding: 2px 12px 12px;
}
</style>
