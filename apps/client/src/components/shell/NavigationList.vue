<template>
  <q-list dense>
    <NavigationEntry v-for="entry in sections.presets" :key="entry.key" :entry="entry" />

    <SectionHeading
      :label="$t('nav.savedFilters')"
      :add-label="$t(sections.add.savedFilters.labelKey)"
      :to="sections.add.savedFilters.path"
    />
    <NavigationEntry v-for="entry in sections.savedFilters" :key="entry.key" :entry="entry" />

    <SectionHeading
      :label="$t('layout.lists')"
      :add-label="$t('layout.newList')"
      :expanded="addingList"
      @add="addingList = !addingList"
    />
    <NewListInput v-if="addingList" @done="addingList = false" />
    <!-- Each list can be dragged to a new place; Move up and Move down in its ⋮ do the same. -->
    <div
      v-for="(entry, index) in sections.lists"
      :key="entry.key"
      class="list-entry row no-wrap items-center"
      :class="dropClass(index)"
      :data-list-id="entry.listId"
      :draggable="renaming === entry.listId ? 'false' : 'true'"
      @dragstart="startDrag($event, entry.listId)"
      @dragover="overDrop($event, index)"
      @dragleave="dropIndex = null"
      @drop="drop($event, index)"
      @dragend="endDrag"
    >
      <ListRenameInput
        v-if="renaming === entry.listId"
        class="col"
        :list-id="entry.listId"
        :title="entry.label ?? ''"
        @done="doneRenaming(entry.listId)"
      />
      <template v-else>
        <NavigationEntry
          class="col"
          :entry="entry"
          :color="entry.color"
          :count="entry.count"
          next-up
        />
        <ListMenu
          :entry="entry"
          :first="index === 0"
          :last="index === sections.lists.length - 1"
          @rename="renaming = entry.listId"
          @style="openStyle(entry.listId)"
          @share="openShare(entry.listId)"
          @move="(by) => move(entry, by)"
          @delete="deleteList(entry.listId)"
        />
      </template>
    </div>

    <SectionHeading
      :label="$t('nav.tags')"
      :add-label="$t(sections.add.tags.labelKey)"
      :to="sections.add.tags.path"
    />
    <NavigationEntry v-for="entry in sections.tags" :key="entry.key" :entry="entry" />

    <q-separator spaced />
    <NavigationEntry
      v-for="entry in sections.bottom"
      :key="entry.key"
      :entry="entry"
      :count="entry.key === 'invitations' ? invitations.length : 0"
    />
  </q-list>
  <ListStyleDialog v-if="styleListId !== null" v-model="styling" :list-id="styleListId" />
  <ShareDialog v-if="shareTarget !== null" v-model="sharing" :target="shareTarget" @left="goHome" />
</template>

<script setup lang="ts">
import { listPresetId, moveInOrder, type Id, type ShareTarget } from '@tdl/domain';
import { nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ListMenu from '@/components/ListMenu.vue';
import ListStyleDialog from '@/components/ListStyleDialog.vue';
import ShareDialog from '@/components/ShareDialog.vue';
import ListRenameInput from '@/components/shell/ListRenameInput.vue';
import NavigationEntry from '@/components/shell/NavigationEntry.vue';
import NewListInput from '@/components/shell/NewListInput.vue';
import SectionHeading from '@/components/shell/SectionHeading.vue';
import { useApp } from '@/composables/useApp.ts';
import { useInvitations } from '@/composables/useInvitations.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { newListRequest } from '@/composables/useShellRequests.ts';
import { listDeletion } from '@/display/delete-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
import {
  movedListOrder,
  rememberedPath,
  type ListEntry,
  type SidebarSections,
} from '@/shell/navigation.ts';
import { notices } from '@/shell/notices.ts';

// The sidebar's entries, also shown by Browse on phones: each section under a small heading with
// + to add one, as in the navigation wireframe. Lists have a ⋮ menu and can be dragged to reorder.
const props = defineProps<{ sections: SidebarSections }>();
const { state, controller } = useApp();
const router = useRouter();
const route = useRoute();
const showNotice = useNotices();

// The layout keeps the invitations up to date.
const { invitations } = useInvitations(controller);

/** Whether the New list field shows, under the Lists heading. */
const addingList = ref(false);
// The palette's New list: the field opens, here or, on phones, in Browse as it shows (just after).
watch(
  newListRequest,
  (request) => {
    if (request !== null && Date.now() - request.at < 2000) addingList.value = true;
  },
  { immediate: true },
);

// Order: Move up, Move down and dragging each save the user's list order, held with an Undo notice.

async function saveOrder(entry: ListEntry, order: Id[] | null): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready' || order === null) return;
  const result = await current.undo.edit(notices.listMoved(entry.label ?? ''), (options) =>
    controller.setAccountSetting('listOrder', order, options),
  );
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
}

function move(entry: ListEntry, by: -1 | 1): Promise<void> {
  const ids = props.sections.lists.map((list) => ({ id: list.listId }));
  return saveOrder(entry, movedListOrder(controller.settings().listOrder, ids, entry.listId, by));
}

const dragging = ref<Id | null>(null);
const dropIndex = ref<number | null>(null);

function startDrag(event: DragEvent, listId: Id): void {
  dragging.value = listId;
  if (event.dataTransfer !== null) event.dataTransfer.effectAllowed = 'move';
}

function overDrop(event: DragEvent, index: number): void {
  if (dragging.value === null) return;
  event.preventDefault();
  dropIndex.value = index;
}

/** Dropped on a list: the dragged list takes its place. */
async function drop(event: DragEvent, index: number): Promise<void> {
  const listId = dragging.value;
  endDrag();
  if (listId === null) return;
  event.preventDefault();
  const ids = props.sections.lists.map((list) => list.listId);
  const entry = props.sections.lists.find((list) => list.listId === listId);
  if (entry === undefined || ids.indexOf(listId) === index) return;
  await saveOrder(entry, moveInOrder(controller.settings().listOrder, ids, listId, index));
}

function endDrag(): void {
  dragging.value = null;
  dropIndex.value = null;
}

/** Where the dragged list would go: above the list it's over when moving up, below when down. */
function dropClass(index: number): string | undefined {
  if (dropIndex.value !== index || dragging.value === null) return undefined;
  const from = props.sections.lists.findIndex((list) => list.listId === dragging.value);
  if (from === index) return undefined;
  return from > index ? 'drop-above' : 'drop-below';
}

// Rename: the entry becomes a field; once it closes, focus goes back to the list's ⋮.

const renaming = ref<Id | null>(null);

async function doneRenaming(listId: Id): Promise<void> {
  renaming.value = null;
  await nextTick();
  document.querySelector<HTMLElement>(`[data-list-menu="${listId}"]`)?.focus();
}

// The dialogs live here, not in the list's entry, so they stay open if the list leaves the
// sidebar (as when the user leaves a shared list).

const styling = ref(false);
const styleListId = ref<Id | null>(null);

function openStyle(listId: Id): void {
  styleListId.value = listId;
  styling.value = true;
}

const sharing = ref(false);
const shareTarget = ref<ShareTarget | null>(null);

function openShare(listId: Id): void {
  shareTarget.value = { kind: 'list', id: listId };
  sharing.value = true;
}

// Delete: the list goes to the Trash with its tasks, held with an Undo notice. The default list
// isn't deleted, and the notice says why. On the list's own page, the app goes to Today first.

async function deleteList(listId: Id): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready') return;
  const deletion = listDeletion(current.replica.state(), current.me, listId);
  if (deletion.kind === 'none') return;
  if (deletion.kind === 'default') {
    showNotice.error(notices.defaultListNotDeleted(deletion.title));
    return;
  }
  if (route.params.presetId === listPresetId(listId)) {
    await router.push(rememberedPath('today', controller.settings()));
  }
  const result = await current.undo.edit(
    notices.listDeleted(deletion.title, deletion.count),
    (options) => current.replica.trashList(listId, options),
  );
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
}

/** After leaving the list, it is gone from the device: go to the user's own tasks. */
async function goHome(): Promise<void> {
  await router.push('/');
}
</script>

<style scoped>
.list-entry {
  padding-right: 4px;
}

.drop-above {
  box-shadow: inset 0 2px 0 var(--q-primary);
}

.drop-below {
  box-shadow: inset 0 -2px 0 var(--q-primary);
}
</style>
