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
            :model-value="tabSlotValue(slot)"
            @update:model-value="(value: TabSlotValue) => choose(index, slot, value)"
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
            :model-value="fixedPageValue(shownFixedPage(slot.page, settings))"
            @update:model-value="(value: FixedPageValue) => choosePage(index, slot, value)"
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
import type { PresetId, Settings, Tab } from '@tdl/domain';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  fixedPageFromValue,
  fixedPageValue,
  shownFixedPage,
  tabFromSlotValue,
  tabSlots,
  tabSlotValue,
  withTabSlot,
  type FixedPageValue,
  type TabSlotValue,
} from '@/display/settings-display.ts';

// The phone's tabs: four slots, each a preset (with a fixed page, or the one it last used) or
// Search, or empty; then Browse, always last and not editable.
const props = defineProps<{
  tabs: readonly Tab[];
  /** The settings in the page's mode, for the pages shown. */
  settings: Settings;
  /** The presets to choose from, named. */
  presetItems: { value: PresetId; label: string }[];
  /** The fixed pages to choose from, named. */
  pageItems: { value: FixedPageValue; label: string }[];
}>();
const emit = defineEmits<{ change: [tabs: Tab[]] }>();

const { t } = useI18n();

const slots = computed(() => tabSlots(props.tabs));

const slotItems = computed((): { value: TabSlotValue; label: string }[] => [
  ...props.presetItems,
  { value: 'search', label: t('nav.search') },
  { value: 'none', label: t('settings.navigation.noTab') },
]);

function choose(index: number, slot: Tab | null, value: TabSlotValue): void {
  emit('change', withTabSlot(props.tabs, index, tabFromSlotValue(slot, value)));
}

function choosePage(index: number, slot: Tab & { kind: 'preset' }, value: FixedPageValue): void {
  emit('change', withTabSlot(props.tabs, index, { ...slot, page: fixedPageFromValue(value) }));
}
</script>
