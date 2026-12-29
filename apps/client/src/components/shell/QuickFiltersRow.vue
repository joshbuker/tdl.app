<template>
  <!-- Never wider than the window: what doesn't fit scrolls sideways, in the row alone. -->
  <div ref="row" class="quick-filters row no-wrap items-center" role="group" :aria-label="label">
    <!-- Phones: first, so it's in sight. The tab's dot says that the preset is changed. -->
    <q-btn
      v-if="changed && phone"
      v-bind="RESET"
      :label="$t('quickFilters.reset')"
      @click="reset"
    />
    <span
      v-for="chip in chips"
      :key="chip.kind"
      :data-item="chip.kind"
      class="chip row no-wrap"
      :class="{ on: chip.on }"
    >
      <q-btn
        v-if="chip.kind === 'nextUp'"
        v-bind="CHIP"
        :outline="!chip.on"
        :icon="chip.on ? 'check' : undefined"
        :label="text(chip.label)"
        :aria-pressed="String(chip.on)"
        @click="toggleNextUp"
      />
      <template v-else>
        <q-btn
          v-bind="CHIP"
          :outline="!chip.on"
          class="open"
          aria-haspopup="dialog"
          :aria-label="
            chip.on ? undefined : $t('quickFilters.chipName', { label: text(chip.label) })
          "
          @click="openMenu(chip.kind)"
        >
          <span class="ellipsis">{{ text(chip.label) }}</span>
        </q-btn>
        <q-btn
          v-if="chip.removeLabel !== null"
          v-bind="CHIP"
          class="remove"
          icon="close"
          :aria-label="text(chip.removeLabel)"
          @click="change(clearFilter(preset, chip.kind))"
        />
      </template>
    </span>
    <span v-if="more.length > 0" data-item="more" class="chip row no-wrap">
      <q-btn
        v-bind="CHIP"
        outline
        class="add"
        color="primary"
        icon="add"
        :label="$t('quickFilters.more')"
        :aria-label="$t('quickFilters.addFilter')"
        aria-haspopup="dialog"
        @click="openMenu('more')"
      />
    </span>
    <SegmentedChoice
      v-if="match !== null"
      v-model="match"
      data-item="match"
      class="match"
      :label="$t('quickFilters.match')"
      :options="matches"
    />
    <span v-if="changed && !phone" class="changed row no-wrap items-center">
      <span class="text-changed">{{ $t('quickFilters.changed') }}</span>
      <q-btn v-bind="RESET" :label="$t('quickFilters.reset')" @click="reset" />
    </span>
    <FilterMenu
      ref="menu"
      :preset="preset"
      :more="more"
      :store="store"
      @error="(key) => emit('error', key)"
      @pick="openMenu"
      @closing="onClosing"
    />
  </div>
</template>

<script setup lang="ts">
import type { FilterKind, Page, PresetId } from '@tdl/domain';
import { useQuasar } from 'quasar';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import SegmentedChoice from '@/components/SegmentedChoice.vue';
import FilterMenu from '@/components/shell/FilterMenu.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import {
  chipsWithOpen,
  filterRowView,
  itemAfter,
  type FilterText,
} from '@/display/filter-display.ts';
import {
  clearFilter,
  queueSettings,
  resetPresetChanges,
  viewUpdate,
  type SettingUpdate,
} from '@/forms/setting-changes.ts';
import { resetPath } from '@/shell/navigation.ts';

// Quick filters, under the header of a preset's page at every width: List, Deadline, Next up, the
// others that are on, "+ Filter", All or Any once two combine, and "Changed · Reset" while the preset
// differs from its defaults. What they say is in display/filter-display.ts.
const props = defineProps<{ preset: PresetId; /** The page open. */ page: Page }>();
const emit = defineEmits<{
  /** Why a change couldn't be saved (a translation key), or null as the next one starts. */
  error: [key: string | null];
}>();

const CHIP = {
  unelevated: true,
  rounded: true,
  dense: true,
  noCaps: true,
  noWrap: true,
  padding: '2px 10px',
};

const RESET = {
  flat: true,
  dense: true,
  noCaps: true,
  color: 'primary',
  padding: '2px 6px',
  class: 'reset',
  'data-item': 'reset',
};

const $q = useQuasar();
const router = useRouter();
const { t } = useI18n();
const { controller } = useApp();
const device = useDevice();
const settings = useSettings();
const label = computed(() => t('quickFilters.title'));
const phone = computed(() => $q.screen.lt.sm);

/** The menu that's open. Its chip stays until it closes. */
const open = ref<FilterKind | 'more' | null>(null);
const view = computed(() =>
  device.value === null ? null : filterRowView(device.value, settings.value, props.preset),
);
const chips = computed(() => (view.value === null ? [] : chipsWithOpen(view.value, open.value)));
const more = computed(() => view.value?.more ?? []);
const changed = computed(() => view.value?.changed ?? false);

function text({ key, params = {}, count }: FilterText): string {
  return count === undefined ? t(key, params) : t(key, params, count);
}

/** The last change made here, stored or refused. */
let pending: Promise<unknown> = Promise.resolve();

/** Stores a change, in turn. Returns why it couldn't (a translation key), or null. */
function store(update: SettingUpdate): Promise<string | null> {
  emit('error', null);
  const result = queueSettings(controller, update);
  pending = result;
  return result;
}

async function change(update: SettingUpdate): Promise<void> {
  const error = await store(update);
  if (error !== null) emit('error', error);
}

function toggleNextUp(): void {
  void change(viewUpdate(props.preset, 'showBlocked', (stored) => !stored.showBlocked));
}

const match = computed({
  get: () => view.value?.match ?? null,
  set: (value) => {
    if (value !== null) void change(viewUpdate(props.preset, 'filterMatch', () => value));
  },
});
const matches = computed(() => [
  { value: 'all' as const, label: t('quickFilters.matchAll') },
  { value: 'any' as const, label: t('quickFilters.matchAny') },
]);

const row = ref<HTMLElement | null>(null);
const menu = ref<InstanceType<typeof FilterMenu> | null>(null);

/** What takes focus of an item of the row: its button, or the option chosen. */
function control(item: string): HTMLElement | null {
  const element = row.value?.querySelector(`[data-item="${item}"]`);
  return element?.querySelector<HTMLElement>('button, input:checked') ?? null;
}

/** Focuses an item, with all of it in sight: what it says may have grown since the row last scrolled. */
function focusItem(item: string): void {
  const found = control(item);
  found?.focus();
  found?.closest('[data-item]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

async function openMenu(kind: FilterKind | 'more'): Promise<void> {
  open.value = kind;
  // A filter picked under + Filter gets its chip first, for its menu to stand at.
  await nextTick();
  const anchor = control(kind);
  if (anchor === null) return;
  anchor.focus();
  menu.value?.open(anchor, kind);
}

/** The menu is closing: focus goes back to its chip, once what it changed is stored. */
async function onClosing(kind: FilterKind | 'more'): Promise<void> {
  await pending;
  await nextTick();
  // Another was opened meanwhile.
  if (open.value !== kind) return;
  const focused = document.activeElement;
  // Not if a press elsewhere closed it, and took focus there.
  if (focused === null || focused === document.body || focused.closest('.filter-menu') !== null) {
    focusItem(kind);
  }
  open.value = null;
}

/** Puts the preset back to its defaults, and goes to its default page if that isn't the one open. */
async function reset(): Promise<void> {
  const { preset, page } = props;
  const path = resetPath(settings.value, preset, page);
  await change((stored) => resetPresetChanges(stored, preset));
  // It couldn't be saved.
  if (changed.value) return;
  if (path !== null) await router.push(path);
  // Once the page has shown, which may have taken focus for its own + Add task.
  await nextTick();
  await nextTick();
  const [first] = items.value;
  if (first !== undefined) focusItem(first);
}

// When the row changes under the focus (a chip or its ✕ goes), focus stays in the row: on the same
// chip, or, if it has gone, on what comes after it. Never on Reset, which a second press would
// choose; from Reset itself, it goes to the first chip.
const items = computed((): string[] => [
  ...chips.value.map((chip) => chip.kind),
  ...(more.value.length > 0 ? ['more'] : []),
  ...(match.value !== null ? ['match'] : []),
]);
watch([items, changed], async ([now], [before]) => {
  const focused = document.activeElement;
  if (focused === null || row.value?.contains(focused) !== true) return;
  const held = focused.closest<HTMLElement>('[data-item]')?.dataset['item'];
  await nextTick();
  if (held === undefined || focused.isConnected) return;
  const next = held === 'reset' ? (now[0] ?? null) : itemAfter(before, now, held);
  if (next !== null) focusItem(next);
});
</script>

<style scoped>
.quick-filters {
  /* For the unseen radios inside it. */
  position: relative;
  gap: 8px;
  padding: 9px 12px;
  overflow-x: auto;
}

/* A long title is cut short, so its ✕ is in the window with it. */
.chip {
  flex: none;
  max-width: min(280px, calc(100vw - 24px));
}

.chip .q-btn {
  /* As high as All or Any, so the page doesn't move when that comes. */
  min-height: 30px;
}

.chip .open {
  flex: 0 1 auto;
  min-width: 0;
}

.on .q-btn {
  background: var(--q-secondary);
  color: #fff;
}

.on .open {
  border-radius: 28px 0 0 28px;
  padding-right: 2px !important;
}

.on .remove {
  flex: none;
  min-width: 28px;
  padding: 2px 6px !important;
  border-radius: 0 28px 28px 0;
}

.chip :deep(.q-icon) {
  font-size: 16px;
}

.chip :deep(.on-left) {
  margin-right: 4px;
}

/* Quasar lightens a button that has focus or the pointer, which takes white text on this blue below
   4.5:1: a ring and a darker blue instead. */
.on :deep(.q-focus-helper) {
  display: none;
}

.on .q-btn:hover {
  filter: brightness(0.9);
}

.on .q-btn:focus-visible {
  outline: 2px solid #fff;
  outline-offset: -4px;
}

.add::before {
  border-style: dashed;
}

.match,
.reset {
  flex: none;
}

.reset {
  min-height: 30px;
  text-decoration: underline;
}

/* At the end of the row, whatever else is in it. */
.changed {
  flex: none;
  margin-left: auto;
}
</style>
