<template>
  <q-toolbar>
    <q-btn
      v-if="ready && !phone"
      flat
      round
      dense
      icon="menu"
      :aria-label="$t('layout.sidebar')"
      @click="emit('toggle-sidebar')"
    />
    <q-toolbar-title v-if="current === null">{{ $t('app.name') }}</q-toolbar-title>
    <template v-else>
      <!-- The page's only heading naming the preset: page bodies don't repeat it. -->
      <h1 v-if="name !== null" class="text-h6 q-my-none q-mx-sm ellipsis">{{ name }}</h1>
      <!-- Phones: the page switcher is a sheet from the bottom, in thumb reach. -->
      <q-btn
        v-if="phone"
        flat
        dense
        no-caps
        icon-right="arrow_drop_down"
        :label="$t(`pages.${current.page}`)"
        aria-haspopup="dialog"
        @click="switching = true"
      />
      <q-tabs v-else dense no-caps shrink class="q-mx-sm" :aria-label="$t('layout.page')">
        <q-route-tab
          v-for="page in pages"
          :key="page"
          :to="presetPath(current.preset, page)"
          :label="$t(`pages.${page}`)"
        />
      </q-tabs>
      <q-space />
      <q-btn
        v-if="!phone"
        flat
        dense
        no-caps
        icon="sort"
        :label="$t('nav.sort')"
        :to="placeholderPath('sort')"
      />
    </template>
    <q-space v-if="current === null" />
    <SyncStatus class="q-mx-sm" />
    <q-btn v-if="ready" flat round dense icon="more_vert" :aria-label="$t('layout.more')">
      <q-menu>
        <q-list>
          <q-item v-close-popup clickable role="menuitem" to="/settings/devices">
            <q-item-section>{{ $t('layout.devices') }}</q-item-section>
          </q-item>
          <q-item v-close-popup clickable role="menuitem" @click="emit('log-out')">
            <q-item-section>{{ $t('layout.logOut') }}</q-item-section>
          </q-item>
        </q-list>
      </q-menu>
    </q-btn>
    <q-btn
      v-if="ready"
      flat
      round
      dense
      icon="notifications"
      :aria-label="$t('nav.notifications')"
      :to="placeholderPath('notifications')"
    />
    <q-dialog
      v-if="current !== null"
      v-model="switching"
      position="bottom"
      aria-labelledby="page-switcher-title"
    >
      <q-card>
        <q-card-section id="page-switcher-title" class="text-subtitle1">
          {{ $t('layout.showAs', { preset: name ?? '' }) }}
        </q-card-section>
        <q-list>
          <q-item
            v-for="page in pages"
            :key="page"
            v-close-popup
            clickable
            :active="page === current.page"
            :to="presetPath(current.preset, page)"
          >
            <q-item-section>{{ $t(`pages.${page}`) }}</q-item-section>
            <q-item-section v-if="page === current.page" side>
              <q-icon name="check" />
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </q-dialog>
  </q-toolbar>
</template>

<script setup lang="ts">
import { shownPages } from '@tdl/domain';
import { useQuasar } from 'quasar';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import SyncStatus from '@/components/SyncStatus.vue';
import { useSettings } from '@/composables/useApp.ts';
import { parsePresetRoute, presetLabel, presetPath } from '@/shell/navigation.ts';
import { placeholderPath } from '@/shell/placeholders.ts';

// The header of every page: on a preset's page, the preset's name and the page switcher (List,
// Calendar, Tree, Graph, as shown in the settings), and Sort; everywhere, the sync status, ⋯ and
// the bell.
const props = defineProps<{ ready: boolean; lists: ReadonlyMap<string, { title: string }> }>();
const emit = defineEmits<{ 'toggle-sidebar': []; 'log-out': [] }>();

const $q = useQuasar();
const { t } = useI18n();
const route = useRoute();
const settings = useSettings();

const phone = computed(() => $q.screen.lt.sm);
const switching = ref(false);
const pages = computed(() => shownPages(settings.value));

/** The preset and page open, on a preset's page. */
const current = computed(() => {
  const { presetId, page } = route.params;
  return typeof presetId === 'string' && typeof page === 'string'
    ? parsePresetRoute(presetId, page)
    : null;
});

const name = computed(() => {
  if (current.value === null) return null;
  const label = presetLabel(current.value.preset, props.lists);
  return label.labelKey === null ? label.label : t(label.labelKey);
});
</script>
