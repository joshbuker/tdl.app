<template>
  <q-list separator>
    <SettingRow
      :mode="mode"
      stacked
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
      stacked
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
            :model-value="fixedPageValue(shownFixedPage(value.page, modeSettings))"
            @update:model-value="
              (page: FixedPageValue) => save({ ...value, page: fixedPageFromValue(page) })
            "
          />
        </div>
      </template>
    </SettingRow>

    <SettingRow
      :mode="mode"
      stacked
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
import {
  useApp,
  useNavigationLists,
  useNavigationTags,
  usePresetNames,
} from '@/composables/useApp.ts';
import {
  fixedPageFromValue,
  fixedPageOptions,
  fixedPageValue,
  presetChoiceLabel,
  presetOptions,
  settingsInMode,
  shownFixedPage,
  usedPresets,
  withPageShown,
  type FixedPageValue,
  type SettingsMode,
} from '@/display/settings-display.ts';
import { resetNavigationChanges, saveSettings } from '@/forms/setting-changes.ts';
import { savedPresetsInOrder } from '@/shell/navigation.ts';

// Navigation settings: the pages shown, what the app opens on, the phone's tabs, and Reset.
const props = defineProps<{ mode: SettingsMode }>();

const { t } = useI18n();
const { state, controller } = useApp();
const names = usePresetNames();
const lists = useNavigationLists();
const tags = useNavigationTags();

/** The settings as this mode edits them (see settingsInMode); read again on every change. */
const modeSettings = computed((): Settings => {
  void state.value;
  return settingsInMode(props.mode, controller);
});

function presetName(preset: PresetId): string {
  const label = presetChoiceLabel(preset, names.value);
  return 'text' in label ? label.text : t(label.key, label.params);
}

const presetItems = computed(() =>
  presetOptions(
    savedPresetsInOrder(modeSettings.value),
    lists.value,
    tags.value,
    usedPresets(modeSettings.value),
  ).map((preset) => ({
    value: preset,
    label: presetName(preset),
  })),
);

const pageName = (page: Page | null): string =>
  page === null ? t('settings.navigation.lastUsed') : t(`pages.${page}`);

const pageItems = computed(() =>
  fixedPageOptions(modeSettings.value).map((page) => ({
    value: fixedPageValue(page),
    label: pageName(page),
  })),
);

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
