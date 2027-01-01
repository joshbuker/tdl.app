<template>
  <!-- The sidebar runs the full height on the left; the header sits above the content only. -->
  <q-layout view="lHh LpR lFf">
    <!-- The header and tab bar in the colour behind the content, not a coloured bar. -->
    <q-header bordered :style="{ backgroundColor: bar }">
      <AppHeader
        :ready="ready !== null"
        :names="names"
        @toggle-sidebar="sidebarOpen = !sidebarOpen"
        @log-out="startLogOut"
      />
      <q-resize-observer @resize="(size) => (bars.header.value = size.height)" />
    </q-header>

    <!-- Wide screens: the sidebar. Its breakpoint matches the phone layout's ($q.screen.lt.sm), so
    one of the two always shows. Not shown on phones, it remounts when the window widens again:
    `sidebarOpen` lives here, so a collapsed sidebar stays collapsed. -->
    <q-drawer
      v-if="ready !== null && !phone"
      v-model="sidebarOpen"
      bordered
      :width="240"
      :breakpoint="599"
    >
      <AppSidebar />
    </q-drawer>

    <!-- Phones: the tab bar, and + above it. -->
    <q-footer v-if="ready !== null && phone" bordered :style="{ backgroundColor: bar }">
      <AppTabBar :names="names" />
      <q-resize-observer @resize="(size) => (bars.footer.value = size.height)" />
    </q-footer>

    <q-page-container>
      <!-- On phones, room below the page for the + button, so it never covers a control. On a
      background the theme's text doesn't read on, a surface behind the page (see appearance.ts). -->
      <TimeZoneBar v-if="ready !== null" />
      <div
        :class="{ 'room-for-add': ready !== null && phone }"
        :style="surface === null ? undefined : { backgroundColor: surface }"
      >
        <router-view />
      </div>
      <q-page-sticky v-if="ready !== null && phone" position="bottom-right" :offset="[18, 18]">
        <AddTaskButton fab />
      </q-page-sticky>
    </q-page-container>

    <TaskDetailDialog v-if="ready !== null" />
    <CreateTaskDialog v-if="ready !== null" />
    <SearchDialog v-if="ready !== null" />
    <SaveFilterDialog v-if="ready !== null" />
    <NewFilterDialog v-if="ready !== null" />
    <NoticeHost :bottom="noticeBottom" />
    <SessionEndedDialog :model-value="showSessionEnded(state, warning)" @log-out="startLogOut" />
    <LogOutDialog :warning="warning" @close="warning = null" @discard="discard" />
    <LoggingOutDialog :model-value="loggingOut" />
  </q-layout>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { computed, provide, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import CreateTaskDialog from '@/components/CreateTaskDialog.vue';
import LoggingOutDialog from '@/components/LoggingOutDialog.vue';
import LogOutDialog from '@/components/LogOutDialog.vue';
import NoticeHost from '@/components/NoticeHost.vue';
import NewFilterDialog from '@/components/shell/NewFilterDialog.vue';
import SaveFilterDialog from '@/components/shell/SaveFilterDialog.vue';
import SearchDialog from '@/components/SearchDialog.vue';
import SessionEndedDialog from '@/components/SessionEndedDialog.vue';
import TaskDetailDialog from '@/components/TaskDetailDialog.vue';
import TimeZoneBar from '@/components/TimeZoneBar.vue';
import AddTaskButton from '@/components/shell/AddTaskButton.vue';
import AppHeader from '@/components/shell/AppHeader.vue';
import AppSidebar from '@/components/shell/AppSidebar.vue';
import AppTabBar from '@/components/shell/AppTabBar.vue';
import { useApp, usePresetNames, useSettings } from '@/composables/useApp.ts';
import { useAddTaskHere, useCreateDialog } from '@/composables/useCreateDialog.ts';
import { useInvitations } from '@/composables/useInvitations.ts';
import { useLayoutBars } from '@/composables/useLayoutBars.ts';
import { logOutKey } from '@/composables/useLogOut.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { useSearchDialog } from '@/composables/useSearchDialog.ts';
import { newEntryRequest } from '@/composables/useShellRequests.ts';
import { useShortcuts } from '@/composables/useShortcuts.ts';
import { useCloseWarning, useHeld } from '@/composables/useUndo.ts';
import { logOut, showSessionEnded, type UnsyncedWarning } from '@/forms/log-out.ts';
import { unsavedEdits } from '@/forms/unsaved-edits.ts';
import { barColour, contentSurface } from '@/shell/appearance.ts';
import { dialogOf } from '@/shell/dialogs.ts';
import { errorNoticeOf } from '@/shell/notices.ts';

// The app shell: the header, and the sidebar on wide screens or the tab bar on phones. Which one
// shows depends on the width alone, and the open preset and page live in the URL, so resizing
// across the breakpoint keeps the user where they are.
const { state, controller } = useApp();
const router = useRouter();
const route = useRoute();
const $q = useQuasar();

const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));
const phone = computed(() => $q.screen.lt.sm);
const names = usePresetNames();

const sidebarOpen = ref(true);
// The palette's New list and New tag open their field in the sidebar, so the sidebar shows.
watch(newEntryRequest, (request) => {
  if (request !== null) sidebarOpen.value = true;
});

// Notices sit above the phone's tab bar and its + button (56 px, 18 px above the tab bar), with
// a gap, or above the create dialog's sheet while it's open; on wider screens, at the bottom of
// the window.
const bars = useLayoutBars();
watch(phone, (now) => {
  if (!now) bars.footer.value = 0;
});
const createDialog = useCreateDialog();
const addTaskHere = useAddTaskHere();
const noticeBottom = computed(() => {
  if (ready.value === null || !phone.value) return 0;
  if (createDialog.context.value !== null) return createDialog.sheetHeight.value + 8;
  return bars.footer.value + 18 + 56 + 8;
});

// Undo: the shortcut, and a warning before closing while a change is held.
const held = useHeld();
const notices = useNotices();
useCloseWarning(held);
// `/` and Ctrl+K open the same box: search and the command palette.
const search = useSearchDialog(router, route);
function openSearch(): boolean {
  if (ready.value === null) return false;
  void search.openSearch();
  return true;
}
useShortcuts(
  {
    undo: () => {
      if (ready.value === null || held.value === null) return false;
      ready.value.undo.undo().catch((error: unknown) => {
        console.error(error);
        notices.error(errorNoticeOf(error));
      });
      return true;
    },
    addTask: addTaskHere.open,
    search: openSearch,
    palette: openSearch,
  },
  // Search or the create dialog is open: no shortcut opens another dialog on top of it.
  () => search.open.value || createDialog.context.value !== null,
  // Task detail is open: search opens over it, with the task's commands; `q` doesn't.
  () => dialogOf(route.query).kind === 'task',
);

const settings = useSettings();
const surface = computed(() => contentSurface(settings.value.background, $q.dark.isActive));
const bar = computed(() => barColour(settings.value.background, $q.dark.isActive));

// The invitations count: asked for once logged in, and again on each navigation.
const { refresh: refreshInvitations } = useInvitations(controller);
watch(
  [() => ready.value?.me.userId, () => router.currentRoute.value.fullPath],
  () => void refreshInvitations(),
  { immediate: true },
);

// Logging out: with unsynced changes, a warning shows first (see forms/log-out.ts). Once logged
// out, the app moves to the login page (followState, in boot/app.ts).
const warning = ref<UnsyncedWarning | null>(null);

// While it takes a moment (the server may not answer at once), a dialog says so and keeps the
// user from making changes, which would be refused. A quick logout doesn't flash it.
const LOGGING_OUT_DELAY_MS = 300;
const loggingOut = ref(false);

async function runLogOut(choice?: 'discard'): Promise<void> {
  const showing = setTimeout(() => {
    loggingOut.value = true;
  }, LOGGING_OUT_DELAY_MS);
  try {
    warning.value = await logOut(controller, unsavedEdits, choice);
  } catch (error) {
    // E.g. the device's data couldn't be deleted: still logged in, and logging out again retries.
    console.error(error);
    notices.error(errorNoticeOf(error));
  } finally {
    clearTimeout(showing);
    loggingOut.value = false;
  }
}

const startLogOut = (): Promise<void> => runLogOut();

provide(logOutKey, startLogOut);

const discard = (): Promise<void> => runLogOut('discard');
</script>

<style scoped>
/* The + button: 56 px, 18 px from the bottom. Inside the page's own height (border-box). */
.room-for-add :deep(.q-page) {
  padding-bottom: 80px;
}
</style>
