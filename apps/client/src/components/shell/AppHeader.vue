<template>
  <!-- Two groups: the preset's name and the page switcher, then the actions, on one line. Beside
  the sidebar, as the window narrows, Sort says less, then Share, Reverse (on Tree) and Sort move
  into ⋯, then the page switcher becomes "List ▾"; a long name is cut short with an ellipsis. -->
  <div class="header row no-wrap items-center q-px-sm">
    <div class="header-start row no-wrap items-center">
      <q-btn
        v-if="ready && !phone"
        flat
        round
        dense
        icon="menu"
        :aria-label="$t('layout.sidebar')"
        @click="emit('toggle-sidebar')"
      />
      <div v-if="current === null" class="text-h6 q-mx-sm ellipsis">{{ $t('app.name') }}</div>
      <template v-else>
        <!-- The page's only heading naming the preset: page bodies don't repeat it. -->
        <q-icon
          v-if="tagIcon !== null"
          class="q-ml-sm"
          size="22px"
          :name="tagIcon.icon"
          :style="{ color: tagIcon.color }"
        />
        <h1 v-if="name !== null" class="text-h6 text-weight-bold q-my-none q-mx-sm ellipsis">
          {{ name }}
        </h1>
        <span v-if="sharedBy !== null" class="text-caption ellipsis">
          {{ $t('list.sharedBy', { who: sharedBy }) }}
        </span>
        <!-- Phones: the page switcher is "List ▾", opening a sheet from the bottom, in thumb reach. -->
        <q-btn
          v-if="phone"
          class="switcher"
          flat
          dense
          no-caps
          icon-right="arrow_drop_down"
          :label="$t(`pages.${current.page}`)"
          aria-haspopup="dialog"
          @click="switching = true"
        />
        <!-- Too narrow beside the sidebar for joined buttons: "List ▾" opening a menu. -->
        <q-btn
          v-else-if="dropdown"
          class="switcher"
          flat
          dense
          no-caps
          icon-right="arrow_drop_down"
          :label="$t(`pages.${current.page}`)"
          aria-haspopup="menu"
        >
          <q-menu>
            <q-list>
              <q-item
                v-for="page in pages"
                :key="page"
                v-close-popup
                clickable
                role="menuitem"
                :active="page === current.page"
                :aria-current="page === current.page ? 'page' : undefined"
                :to="presetPath(current.preset, page)"
                @click="savePage(page)"
              >
                <q-item-section side><q-icon :name="PAGE_ICONS[page]" /></q-item-section>
                <q-item-section>{{ $t(`pages.${page}`) }}</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
        <!-- Wider: joined buttons right after the preset's name. -->
        <PageSwitcher
          v-else
          class="switcher q-mx-sm"
          :preset="current.preset"
          :current="current.page"
          :pages="pages"
          :icons="pageIcons"
          @switch="savePage"
        />
      </template>
    </div>
    <div class="actions row no-wrap items-center q-ml-auto">
      <template v-if="current !== null">
        <q-btn
          v-if="header.shareListId !== null && !narrow"
          flat
          dense
          no-caps
          icon="share"
          :label="compact ? undefined : $t('list.share')"
          :aria-label="$t('list.share')"
          @click="openShare(header.shareListId)"
        >
          <q-tooltip v-if="compact">{{ $t('list.share') }}</q-tooltip>
        </q-btn>
        <!-- Outlined, and filled while the tree is reversed, so more than colour tells. -->
        <q-btn
          v-if="onTree && !sortInMore"
          class="reverse"
          :class="{ 'q-mx-xs': !compact, 'q-px-sm': reverseLabelled }"
          :outline="!reversed"
          :unelevated="reversed"
          :color="reversed ? 'secondary' : undefined"
          dense
          no-caps
          no-wrap
          icon="swap_vert"
          :label="reverseLabelled ? $t('layout.reverse') : undefined"
          :aria-label="$t('layout.reverseTree')"
          :aria-pressed="String(reversed)"
          @click="reverse"
        >
          <q-tooltip v-if="!reverseLabelled">{{ $t('layout.reverseTree') }}</q-tooltip>
        </q-btn>
        <q-btn
          v-if="!sortInMore"
          ref="sortButton"
          flat
          dense
          no-caps
          no-wrap
          icon="sort"
          :label="compact ? undefined : roomy ? sortText : $t('sorts.title')"
          :aria-label="sortText"
          aria-haspopup="dialog"
          @click="openSort"
        >
          <q-tooltip v-if="compact || (!roomy && sortedBy !== null)">{{ sortText }}</q-tooltip>
        </q-btn>
      </template>
      <SyncStatus class="q-mx-sm" :compact="compact && !phone" />
      <q-btn
        v-if="ready"
        ref="moreButton"
        flat
        round
        dense
        icon="more_vert"
        :aria-label="$t('layout.more')"
        aria-haspopup="menu"
      >
        <!-- The Sort menu may stand here too. -->
        <q-menu @before-show="sortMenu?.close()">
          <q-list>
            <template v-if="sortInMore && current !== null">
              <q-item
                v-if="narrow && header.shareListId !== null"
                v-close-popup
                clickable
                role="menuitem"
                @click="openShare(header.shareListId)"
              >
                <q-item-section>{{ $t('list.share') }}</q-item-section>
              </q-item>
              <q-item
                v-if="onTree"
                clickable
                role="menuitemcheckbox"
                :aria-checked="String(reversed)"
                @click="reverse"
              >
                <q-item-section>{{ $t('layout.reverseTree') }}</q-item-section>
                <q-item-section side>
                  <q-icon :name="reversed ? 'check_box' : 'check_box_outline_blank'" />
                </q-item-section>
              </q-item>
              <q-item
                v-close-popup
                clickable
                role="menuitem"
                aria-haspopup="dialog"
                @click="openSort"
              >
                <q-item-section>
                  <q-item-label>{{ $t('sorts.title') }}</q-item-label>
                  <q-item-label v-if="sortedBy !== null" caption>{{ sortedBy }}</q-item-label>
                </q-item-section>
              </q-item>
              <q-separator />
            </template>
            <template v-if="toggles !== null">
              <q-item
                v-for="toggle in toggles"
                :key="toggle.property"
                clickable
                role="menuitemcheckbox"
                :aria-checked="String(toggle.checked)"
                @click="flipToggle(toggle.property)"
              >
                <q-item-section>{{ toggle.label }}</q-item-section>
                <q-item-section side>
                  <q-icon :name="toggle.checked ? 'check_box' : 'check_box_outline_blank'" />
                </q-item-section>
              </q-item>
              <q-item
                v-if="current !== null"
                v-close-popup
                clickable
                role="menuitem"
                aria-haspopup="dialog"
                @click="saveAsNew(current.preset)"
              >
                <q-item-section>{{ $t('saveFilter.menu') }}</q-item-section>
              </q-item>
              <q-separator />
            </template>
            <q-item v-close-popup clickable role="menuitem" to="/settings/account">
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
              @click="savePage(page)"
            >
              <q-item-section side><q-icon :name="PAGE_ICONS[page]" /></q-item-section>
              <q-item-section>{{ $t(`pages.${page}`) }}</q-item-section>
              <q-item-section v-if="page === current.page" side>
                <q-icon name="check" />
              </q-item-section>
            </q-item>
          </q-list>
        </q-card>
      </q-dialog>
      <SortMenu
        v-if="current !== null"
        ref="sortMenu"
        :preset="current.preset"
        :store="store"
        @error="(key) => (settingError = key)"
      />
      <ShareDialog
        v-if="shareTarget !== null"
        v-model="sharing"
        :target="shareTarget"
        @left="goHome"
      />
    </div>
  </div>
  <q-separator v-if="current !== null" />
  <QuickFiltersRow
    v-if="current !== null"
    :preset="current.preset"
    @error="(key) => (settingError = key)"
  />
  <!-- A change from the header that couldn't be saved. -->
  <q-banner v-if="settingError !== null" dense class="bg-negative text-white" role="alert">
    {{ $t(settingError) }}
    <template #action>
      <q-btn flat dense :label="$t('share.close')" @click="settingError = null" />
    </template>
  </q-banner>
</template>

<script setup lang="ts">
import {
  baseOf,
  offersShowLater,
  presetView,
  shownPages,
  type Id,
  type Page,
  type PresetId,
  type ShareTarget,
} from '@tdl/domain';
import { useQuasar, type QBtn } from 'quasar';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import ShareDialog from '@/components/ShareDialog.vue';
import SyncStatus from '@/components/SyncStatus.vue';
import PageSwitcher from '@/components/shell/PageSwitcher.vue';
import QuickFiltersRow from '@/components/shell/QuickFiltersRow.vue';
import SortMenu from '@/components/shell/SortMenu.vue';
import { useApp, useDevice, usePageMemory, usePeople, useSettings } from '@/composables/useApp.ts';
import { saveFilterRequest } from '@/composables/useShellRequests.ts';
import {
  presetHeaderView,
  presetTagIcon,
  type PresetHeaderView,
} from '@/display/preset-display.ts';
import { SHARE_PEOPLE_KEYS, peopleLabel } from '@/display/sharing-display.ts';
import { sortSummary } from '@/display/sort-display.ts';
import { queueSettings, viewUpdate, type SettingUpdate } from '@/forms/setting-changes.ts';
import {
  PAGE_ICONS,
  pageChange,
  presetLabel,
  presetPageOfRoute,
  presetPath,
  type PresetNames,
} from '@/shell/navigation.ts';
import { placeholderPath } from '@/shell/placeholders.ts';

// The header of every page: on a preset's page, the preset's name (with a tag's icon, and who
// shares it, for a list), the page switcher (List, Calendar, Tree, Graph, as shown in the
// settings), Share for a list, Reverse on Tree, Sort, and in ⋯ whether to show completed and later
// tasks, with the quick filters beneath; everywhere, the sync status, ⋯ and the bell.
const props = defineProps<{ ready: boolean; names: PresetNames }>();
const emit = defineEmits<{ 'toggle-sidebar': []; 'log-out': [] }>();

const $q = useQuasar();
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const settings = useSettings();
const { state, controller } = useApp();
const device = useDevice();
const person = usePeople();

const phone = computed(() => $q.screen.lt.sm);
// Below this, Sort says only "Sort", not what the page is sorted by. Larger text needs more room.
const roomy = computed(() => $q.screen.width >= 1280 * settings.value.textScale);
// Below this, the page switcher leaves out its icons, which would take the name's room.
const pageIcons = computed(() => $q.screen.width >= 1180 * settings.value.textScale);
// Below Quasar's `md` breakpoint the sidebar leaves the header too little room for labelled
// buttons: Share and Sort are icons, named by their tooltips and labels.
const compact = computed(() => $q.screen.lt.md);
// Reverse's label, on Tree only, goes before Sort's, to leave the preset's name room.
const reverseLabelled = computed(() => $q.screen.width >= 1180 * settings.value.textScale);
// Narrower still, below about 840 px, even icons don't leave the header room on one line: Share
// and Sort move into ⋯, as Reverse does on Tree. Below about 760 px the joined page buttons leave
// the name too little room, and the switcher becomes "List ▾" with a menu.
const narrow = computed(() => !phone.value && $q.screen.width < 840);
const dropdown = computed(() => !phone.value && $q.screen.width < 760);
// Phones have no room for Sort or Reverse in the header either; Share stays there.
const sortInMore = computed(() => phone.value || narrow.value);
const switching = ref(false);
const pages = computed(() => shownPages(settings.value));

/** The preset and page open, on a preset's page. */
const current = computed(() => presetPageOfRoute(route.params));

const name = computed(() => {
  if (current.value === null) return null;
  const label = presetLabel(current.value.preset, props.names);
  return label.labelKey === null ? label.label : t(label.labelKey);
});

const onTree = computed(() => current.value?.page === 'tree');
const memory = usePageMemory();
/** Remembered on the device, once for every preset: not a setting, so no preset says it changed. */
const reversed = computed(() => memory.value.reversed);

/** A write that fails is reported by the controller, and what is shown stays. */
function reverse(): void {
  void controller.setTreeReversed(!reversed.value);
}

const header = computed((): PresetHeaderView => {
  if (current.value === null || state.value.kind !== 'ready' || device.value === null) {
    return { shareListId: null, sharedBy: null };
  }
  return presetHeaderView(device.value, state.value.me, current.value.preset);
});

/** A tag's icon, before its name. */
const tagIcon = computed(() =>
  current.value === null || device.value === null
    ? null
    : presetTagIcon(device.value, current.value.preset),
);

/** Who shares the list, short on room in the header. */
const sharedBy = computed(() => {
  const ownerId = header.value.sharedBy;
  if (ownerId === null) return null;
  const label = peopleLabel(person.value(ownerId), false, 'short', SHARE_PEOPLE_KEYS);
  return 'key' in label ? t(label.key) : label.text;
});

// Changes from the header go where the effective value comes from (see changeSettings), in turn with
// the quick filters', each worked out from the settings as they are by then (see queueSettings).
const settingError = ref<string | null>(null);

/** Stores a change, in turn. Gives why it couldn't (a translation key), or null. */
function store(update: SettingUpdate): Promise<string | null> {
  settingError.value = null;
  return queueSettings(controller, update);
}

async function change(update: SettingUpdate): Promise<void> {
  const error = await store(update);
  if (error !== null) settingError.value = error;
}

/** Switching page remembers it for the preset. */
async function savePage(page: Page): Promise<void> {
  if (current.value === null) return;
  const { preset } = current.value;
  await change((stored) => {
    const changed = pageChange(stored, preset, page);
    return changed === null ? [] : [changed];
  });
}

function saveAsNew(preset: PresetId): void {
  saveFilterRequest.value = { preset };
}

type Toggle = 'showCompleted' | 'showLater';

/** Show completed and scheduled-later tasks (Next up, a quick filter, hides blocked ones); Today and Upcoming have no later to hide. */
const toggles = computed(() => {
  if (current.value === null) return null;
  const { preset } = current.value;
  const base = baseOf(settings.value, preset);
  // A saved preset that isn't there.
  if (base === null) return null;
  const view = presetView(settings.value, preset);
  const all: { property: Toggle; label: string; checked: boolean }[] = [
    { property: 'showCompleted', label: t('layout.showCompleted'), checked: view.showCompleted },
    { property: 'showLater', label: t('layout.showLater'), checked: view.showLater },
  ];
  return all.filter((toggle) => toggle.property !== 'showLater' || offersShowLater(base));
});

async function flipToggle(property: Toggle): Promise<void> {
  if (current.value === null) return;
  await change(viewUpdate(current.value.preset, property, (view) => !view[property]));
}

const sortMenu = ref<InstanceType<typeof SortMenu> | null>(null);
const sortButton = ref<QBtn | null>(null);
const moreButton = ref<QBtn | null>(null);

/** What the page is sorted by, "Own deadline +1", or null with no sorts. */
const sortedBy = computed(() => {
  if (current.value === null) return null;
  const summary = sortSummary(settings.value, current.value.preset);
  if (summary === null) return null;
  const first = t(summary.first.key);
  return summary.more === 0 ? first : t('sorts.more', { first, count: summary.more });
});
const sortText = computed(() =>
  sortedBy.value === null ? t('sorts.title') : t('sorts.button', { summary: sortedBy.value }),
);

/** What opens the Sort menu: its button, or ⋯ where it's in there. */
function sortOpener(): HTMLElement | null {
  const button = (sortInMore.value ? moreButton : sortButton).value;
  return (button?.$el as HTMLElement | undefined) ?? null;
}

/** Opens the Sort menu at what opens it. If that is ⋯, its own menu closes meanwhile. */
function openSort(): void {
  const opener = sortOpener();
  if (opener !== null) sortMenu.value?.open(opener);
}

// Resizing the window can take away the button the menu stands at, or make it a sheet: it closes,
// and focus goes to what opens it now.
watch([sortInMore, phone], async () => {
  if (sortMenu.value?.close() !== true) return;
  await nextTick();
  sortOpener()?.focus();
});

// The dialog keeps its list while open, so leaving it (which removes the list) can finish.
const sharing = ref(false);
const shareTarget = ref<ShareTarget | null>(null);

function openShare(listId: Id): void {
  shareTarget.value = { kind: 'list', id: listId };
  sharing.value = true;
}

/** After leaving the list, it is gone from the device: go to the user's own tasks. */
async function goHome(): Promise<void> {
  await router.push('/');
}
</script>

<style scoped>
.header {
  min-height: 50px;
}

/* A muted edge, as the page switcher's. */
.reverse.q-btn--outline::before {
  border-color: #808080;
}

/* Fills the line beside the actions; only the name gives way, cut short with an ellipsis. */
.header-start {
  flex: 1 1 0;
  min-width: 0;
}

.header-start h1 {
  min-width: 0;
}

.switcher,
.actions {
  flex: none;
}
</style>
