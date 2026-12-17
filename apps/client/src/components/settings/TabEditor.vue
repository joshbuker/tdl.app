<template>
  <q-list dense>
    <q-item v-for="(slot, index) in slots" :key="index" class="q-px-none">
      <q-item-section>
        <div class="row q-col-gutter-sm">
          <q-select
            class="col-12 col-sm-6"
            dense
            outlined
            emit-value
            map-options
            :label="$t('settings.navigation.tab', { n: index + 1 })"
            :options="slotItems"
            :model-value="slotValue(slot)"
            @update:model-value="(value: string) => choose(index, value)"
          />
          <q-select
            v-if="slot !== null && slot.kind === 'preset'"
            class="col-12 col-sm-6"
            dense
            outlined
            emit-value
            map-options
            :label="$t('settings.navigation.tabPage', { n: index + 1 })"
            :options="pageItems"
            :model-value="pageValue(slot.page)"
            @update:model-value="(value: string) => choosePage(index, slot, value)"
          />
        </div>
      </q-item-section>
    </q-item>
    <q-item class="q-px-none">
      <q-item-section avatar><q-icon name="menu" /></q-item-section>
      <q-item-section>
        <q-item-label>{{ $t('nav.browse') }}</q-item-label>
        <q-item-label caption>{{ $t('settings.navigation.browseNote') }}</q-item-label>
      </q-item-section>
    </q-item>
  </q-list>
</template>

<script setup lang="ts">
import type { Page, PresetId, Settings, Tab } from '@tdl/domain';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { shownFixedPage, tabSlots, withTabSlot } from '@/display/settings-display.ts';

// The phone's tabs: four slots, each a preset (with a fixed page, or the one it last used) or
// Search, or empty; then Browse, always last and not editable.
const props = defineProps<{
  tabs: readonly Tab[];
  /** The settings in the page's mode, for the pages shown. */
  settings: Settings;
  /** The presets to choose from, named. */
  presetItems: { value: PresetId; label: string }[];
  /** The fixed pages to choose from, named: 'last' is "Last used". */
  pageItems: { value: Page | 'last'; label: string }[];
}>();
const emit = defineEmits<{ change: [tabs: Tab[]] }>();

const { t } = useI18n();

const slots = computed(() => tabSlots(props.tabs));

const slotItems = computed(() => [
  ...props.presetItems,
  { value: 'search', label: t('nav.search') },
  { value: 'none', label: t('settings.navigation.noTab') },
]);

function slotValue(slot: Tab | null): string {
  if (slot === null) return 'none';
  return slot.kind === 'search' ? 'search' : slot.preset;
}

function pageValue(page: Page | null): Page | 'last' {
  return shownFixedPage(page, props.settings) ?? 'last';
}

function choose(index: number, value: string): void {
  const slot = slots.value[index] ?? null;
  // A preset keeps the slot's fixed page, if it had one.
  const page = slot !== null && slot.kind === 'preset' ? slot.page : null;
  const tab: Tab | null =
    value === 'none'
      ? null
      : value === 'search'
        ? { kind: 'search' }
        : { kind: 'preset', preset: value as PresetId, page };
  emit('change', withTabSlot(props.tabs, index, tab));
}

function choosePage(index: number, slot: Tab & { kind: 'preset' }, value: string): void {
  const page = value === 'last' ? null : (value as Page);
  emit('change', withTabSlot(props.tabs, index, { ...slot, page }));
}
</script>
