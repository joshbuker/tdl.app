<template>
  <q-layout view="hHh lpR fFf">
    <q-header elevated>
      <AppHeader
        :ready="ready !== null"
        :lists="listsById"
        @toggle-sidebar="sidebarOpen = !sidebarOpen"
        @log-out="startLogOut"
      />
    </q-header>

    <!-- Wide screens: the sidebar. Its breakpoint matches the phone layout's ($q.screen.lt.sm), so
    one of the two always shows. -->
    <q-drawer
      v-if="ready !== null && !phone"
      v-model="sidebarOpen"
      show-if-above
      bordered
      :breakpoint="599"
    >
      <AppSidebar :lists="lists" />
    </q-drawer>

    <!-- Phones: the tab bar, and + above it. -->
    <q-footer v-if="ready !== null && phone" bordered class="bg-white">
      <AppTabBar :lists="listsById" />
    </q-footer>

    <q-page-container>
      <router-view />
      <q-page-sticky v-if="ready !== null && phone" position="bottom-right" :offset="[18, 18]">
        <AddTaskButton fab />
      </q-page-sticky>
    </q-page-container>

    <SessionEndedDialog :model-value="showSessionEnded(state, warning)" @log-out="startLogOut" />
    <LogOutDialog :warning="warning" @close="warning = null" @discard="discard" />
  </q-layout>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import LogOutDialog from '@/components/LogOutDialog.vue';
import SessionEndedDialog from '@/components/SessionEndedDialog.vue';
import AddTaskButton from '@/components/shell/AddTaskButton.vue';
import AppHeader from '@/components/shell/AppHeader.vue';
import AppSidebar from '@/components/shell/AppSidebar.vue';
import AppTabBar from '@/components/shell/AppTabBar.vue';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { useInvitations } from '@/composables/useInvitations.ts';
import { logOut, showSessionEnded, type UnsyncedWarning } from '@/forms/log-out.ts';
import { navigationLists } from '@/shell/navigation.ts';

// The app shell: the header, and the sidebar on wide screens or the tab bar on phones. Which one
// shows depends on the width alone, and the open preset and page live in the URL, so resizing
// across the breakpoint keeps the user where they are.
const { state, controller } = useApp();
const router = useRouter();
const $q = useQuasar();

const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));
const phone = computed(() => $q.screen.lt.sm);
const device = useDevice();
const listsById = computed(() => device.value?.lists ?? new Map<string, { title: string }>());
const lists = computed(() =>
  ready.value === null ? [] : navigationLists(listsById.value, ready.value.me.defaultListId),
);

const sidebarOpen = ref(false);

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

async function startLogOut(): Promise<void> {
  warning.value = await logOut(controller);
}

async function discard(): Promise<void> {
  warning.value = await logOut(controller, 'discard');
}
</script>
