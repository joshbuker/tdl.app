<template>
  <q-list>
    <SettingRow
      :mode="mode"
      field="pagesShown"
      :label="$t('settings.navigation.pagesShown')"
      :format="formatPages"
    >
      <template #default="{ value, save }">
        <q-toggle
          v-for="page in PAGES"
          :key="page"
          :label="$t(`pages.${page}`)"
          :model-value="value.includes(page)"
          :disable="page === 'list'"
          @update:model-value="(on: boolean) => save(withPageShown(value, page, on))"
        />
      </template>
    </SettingRow>

    <SettingRow
      :mode="mode"
      field="start"
      :label="$t('settings.navigation.start')"
      :format="formatChoice"
    >
      <template #default="{ value, save }">
        <div class="row q-col-gutter-sm">
          <q-select
            class="col-12 col-sm-6"
            dense
            outlined
            emit-value
            map-options
            :label="$t('settings.navigation.start')"
            :options="presetItems"
            :model-value="value.preset"
            @update:model-value="(preset: PresetId) => save({ ...value, preset })"
          />
          <q-select
            class="col-12 col-sm-6"
            dense
            outlined
            emit-value
            map-options
            :label="$t('settings.navigation.startPage')"
            :options="pageItems"
            :model-value="shownFixedPage(value.page, modeSettings) ?? LAST"
            @update:model-value="(page: Page | 'last') => save({ ...value, page: fromItem(page) })"
          />
        </div>
      </template>
    </SettingRow>

    <SettingRow
      :mode="mode"
      field="tabs"
      :label="$t('settings.navigation.tabs')"
      :format="formatTabs"
    >
      <template #default="{ value, save }">
        <TabEditor
          :tabs="value"
          :settings="modeSettings"
          :preset-items="presetItems"
          :page-items="pageItems"
          @change="save"
        />
      </template>
    </SettingRow>

    <q-item>
      <q-item-section>
        <div>
          <q-btn outline no-caps :label="$t('settings.navigation.reset')" @click="reset" />
        </div>
        <div v-if="resetError !== null" role="alert" class="text-negative">
          {{ $t(resetError) }}
        </div>
      </q-item-section>
    </q-item>
  </q-list>
</template>

<script setup lang="ts">
import { PAGES, type Page, type PresetId, type Settings, type Tab } from '@tdl/domain';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import SettingRow from '@/components/settings/SettingRow.vue';
import TabEditor from '@/components/settings/TabEditor.vue';
import { useApp, useDevice, useNavigationLists, useSettings } from '@/composables/useApp.ts';
import {
  fixedPageOptions,
  presetOptions,
  settingRowView,
  shownFixedPage,
  withPageShown,
  type SettingsMode,
} from '@/display/settings-display.ts';
import { resetNavigationChanges, saveSettings } from '@/forms/setting-changes.ts';
import { presetLabel } from '@/shell/navigation.ts';

// Navigation settings: the pages shown, what the app opens on, the phone's tabs, and Reset.
const props = defineProps<{ mode: SettingsMode }>();

const LAST = 'last' as const;

const { t } = useI18n();
const { state, controller } = useApp();
const settings = useSettings();
const device = useDevice();
const lists = useNavigationLists();

/** The settings as this mode edits them: in Account mode, with the account's pages shown. */
const modeSettings = computed((): Settings => {
  void state.value;
  const pagesShown = settingRowView(props.mode, 'pagesShown', controller).value as Page[];
  return { ...settings.value, pagesShown };
});

function presetName(preset: PresetId): string {
  const label = presetLabel(preset, device.value?.lists ?? new Map<string, { title: string }>());
  if (label.labelKey !== null) return t(label.labelKey);
  return label.label ?? t('settings.navigation.unknownList');
}

const presetItems = computed(() =>
  presetOptions(lists.value).map((preset) => ({ value: preset, label: presetName(preset) })),
);

const pageName = (page: Page | null): string =>
  page === null ? t('settings.navigation.lastUsed') : t(`pages.${page}`);

const pageItems = computed(() =>
  fixedPageOptions(modeSettings.value).map((page) => ({
    value: page ?? LAST,
    label: pageName(page),
  })),
);

const fromItem = (page: Page | 'last'): Page | null => (page === LAST ? null : page);

const formatPages = (pages: Page[]): string => pages.map((page) => pageName(page)).join(', ');

function formatChoice(choice: Settings['start']): string {
  if (choice.page === null) return presetName(choice.preset);
  return t('settings.navigation.choice', {
    preset: presetName(choice.preset),
    page: pageName(choice.page),
  });
}

const formatTabs = (tabs: Tab[]): string =>
  tabs.map((tab) => (tab.kind === 'search' ? t('nav.search') : formatChoice(tab))).join(', ');

const resetError = ref<string | null>(null);

async function reset(): Promise<void> {
  resetError.value = await saveSettings(controller, props.mode, resetNavigationChanges());
}
</script>
