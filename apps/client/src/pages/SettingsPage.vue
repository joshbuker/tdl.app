<template>
  <q-page padding>
    <h1 class="text-h5 q-mt-none">{{ $t('settings.title') }}</h1>
    <div class="row q-col-gutter-lg">
      <!-- Wide: the categories beside the chosen one. Narrow: the categories, then one. -->
      <nav
        v-if="!stacked || shown === null"
        :aria-label="$t('settings.categoriesLabel')"
        :class="stacked ? 'col-12' : 'col-auto categories'"
      >
        <q-list>
          <q-item
            v-for="c in categories"
            :key="c.key"
            clickable
            :to="`/settings/${c.key}`"
            :active="c.key === shown"
            :aria-current="c.key === shown ? 'page' : undefined"
          >
            <q-item-section>{{ $t(c.labelKey) }}</q-item-section>
            <q-item-section v-if="stacked" side><q-icon name="chevron_right" /></q-item-section>
          </q-item>
        </q-list>
      </nav>

      <section v-if="shown !== null" class="col category" aria-labelledby="settings-category">
        <q-btn
          v-if="stacked"
          flat
          dense
          no-caps
          icon="arrow_back"
          :label="$t('settings.title')"
          :aria-label="$t('settings.back')"
          to="/settings"
        />
        <!-- The switch stays at the top of every category; it opens on Account each time. -->
        <div class="q-my-sm">
          <!-- Filled with `secondary`, on which white text keeps 4.5:1 in both themes. -->
          <q-btn-toggle
            v-model="mode"
            no-caps
            unelevated
            dense
            padding="4px 12px"
            toggle-color="secondary"
            role="group"
            :aria-label="$t('settings.mode.label')"
            :options="modeOptions"
          />
        </div>
        <q-banner v-if="mode === 'device'" rounded class="q-mb-sm">
          <template #avatar><q-icon name="smartphone" color="primary" /></template>
          <div class="text-weight-bold">
            {{ $t('settings.deviceBanner', { device: deviceName }) }}
          </div>
          <!-- Account's rows belong to the account, so they're the same in both modes. -->
          <div>
            {{
              shown === 'account'
                ? $t('settings.deviceBannerAccount')
                : $t('settings.deviceBannerNote')
            }}
          </div>
        </q-banner>
        <h2 id="settings-category" class="text-h6 q-my-sm">
          {{ $t(`settings.categories.${shown}`) }}
        </h2>
        <AccountSettings v-if="shown === 'account'" />
        <LanguageSettings v-else-if="shown === 'language'" :mode="mode" />
        <AppearanceSettings v-else-if="shown === 'appearance'" :mode="mode" />
        <NavigationSettings v-else-if="shown === 'navigation'" :mode="mode" />
        <TasksSettings v-else-if="shown === 'tasks'" :mode="mode" />
        <q-list v-else>
          <PlaceholderRow
            v-for="key in CATEGORY_PLACEHOLDERS[shown]"
            :key="key"
            :placeholder-key="key"
          />
        </q-list>
      </section>
      <p v-else-if="unknown" role="alert" class="col">{{ $t('settings.notFound') }}</p>
    </div>
  </q-page>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import AccountSettings from '@/components/settings/AccountSettings.vue';
import AppearanceSettings from '@/components/settings/AppearanceSettings.vue';
import LanguageSettings from '@/components/settings/LanguageSettings.vue';
import NavigationSettings from '@/components/settings/NavigationSettings.vue';
import PlaceholderRow from '@/components/settings/PlaceholderRow.vue';
import TasksSettings from '@/components/settings/TasksSettings.vue';
import {
  CATEGORY_PLACEHOLDERS,
  deviceDescription,
  settingsCategories,
  type SettingsCategoryKey,
  type SettingsMode,
} from '@/display/settings-display.ts';
import { deviceInfo } from '@/platform/device-info.ts';
import { appMode } from '@/platform/select.ts';

// Settings: categories, the Account | This device switch, and the chosen category's rows. Changes
// save as they're made. The mode isn't remembered: Settings opens on Account each time.
const props = defineProps<{ category: string | null }>();

const $q = useQuasar();
const { t } = useI18n();
// Phones, and windows where the sidebar leaves no room for the categories beside a category
// (below Quasar's `md` breakpoint): the categories, then one, with a way back.
const stacked = computed(() => $q.screen.lt.md);

// Nobody is an admin until plan 23 builds Administration.
const categories = settingsCategories(false);

const known = computed(() => categories.find((c) => c.key === props.category)?.key ?? null);
const unknown = computed(() => props.category !== null && known.value === null);

/** The category shown: the one in the address, or when wide Account. Narrow, they're listed first. */
const shown = computed((): SettingsCategoryKey | null => {
  if (props.category === null) return stacked.value ? null : 'account';
  return known.value;
});

const mode = ref<SettingsMode>('account');
const modeOptions = computed(() => [
  { value: 'account', label: t('settings.mode.account') },
  { value: 'device', label: t('settings.mode.device') },
]);

const deviceName = computed(() => {
  const { key, params } = deviceDescription(
    deviceInfo(appMode(import.meta.env), navigator.userAgent),
  );
  return t(key, params);
});
</script>

<style scoped>
.categories {
  width: 240px;
}

/* Rows stay short enough to read across, as in the settings wireframe. */
.category {
  max-width: 720px;
}
</style>
