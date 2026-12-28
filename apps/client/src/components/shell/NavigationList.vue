<template>
  <q-list dense>
    <NavigationEntry v-for="entry in sections.presets" :key="entry.key" :entry="entry" />

    <SectionHeading
      :label="$t('nav.savedFilters')"
      :add-label="$t(sections.add.savedFilters.labelKey)"
      :to="sections.add.savedFilters.path"
    />
    <NavigationEntry v-for="entry in sections.savedFilters" :key="entry.key" :entry="entry" />

    <EntrySection kind="list" :entries="sections.lists" @share="openShare" @delete="deleteList" />
    <EntrySection kind="tag" :entries="sections.tags" @delete="deleteTag" />

    <q-separator spaced />
    <NavigationEntry
      v-for="entry in sections.bottom"
      :key="entry.key"
      :entry="entry"
      :count="entry.key === 'invitations' ? invitations.length : 0"
    />
  </q-list>
  <ShareDialog v-if="shareTarget !== null" v-model="sharing" :target="shareTarget" @left="goHome" />
  <DeleteTagDialog
    v-if="tagToDelete !== null"
    v-model="confirmingTag"
    :title="tagToDelete.title"
    :count="tagToDelete.count"
    @delete="deleteUsedTag(tagToDelete.id)"
  />
</template>

<script setup lang="ts">
import { listPresetId, tagPresetId, type Id, type PresetId, type ShareTarget } from '@tdl/domain';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DeleteTagDialog from '@/components/DeleteTagDialog.vue';
import ShareDialog from '@/components/ShareDialog.vue';
import EntrySection from '@/components/shell/EntrySection.vue';
import NavigationEntry from '@/components/shell/NavigationEntry.vue';
import SectionHeading from '@/components/shell/SectionHeading.vue';
import { useApp } from '@/composables/useApp.ts';
import { useInvitations } from '@/composables/useInvitations.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { listDeletion, tagDeletion } from '@/display/delete-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { rememberedPath, type SidebarSections } from '@/shell/navigation.ts';
import { notices } from '@/shell/notices.ts';

// The sidebar's entries, also shown by Browse on phones: each section under a small heading with
// + to add one, as in the navigation wireframe. Lists and tags share EntrySection.
defineProps<{ sections: SidebarSections }>();
const { state, controller } = useApp();
const router = useRouter();
const route = useRoute();
const showNotice = useNotices();

// The layout keeps the invitations up to date.
const { invitations } = useInvitations(controller);

// The dialogs live here, not in the list's or tag's entry, so they stay open if it leaves the
// sidebar (as when the user leaves a shared list).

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
  await leavePage(listPresetId(listId));
  const result = await current.undo.edit(
    notices.listDeleted(deletion.title, deletion.count),
    (options) => current.replica.trashList(listId, options),
  );
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
}

/** On the preset's own page, goes to Today, before what the page shows is deleted. */
async function leavePage(preset: PresetId): Promise<void> {
  if (route.params.presetId !== preset) return;
  await router.push(rememberedPath('today', controller.settings()));
}

// Delete a tag: one that no task has is held with an Undo notice. One that tasks have asks first,
// and is then deleted for good.

const confirmingTag = ref(false);
/** The tag asked about, with its title and count as they were when asking. */
const tagToDelete = ref<{ id: Id; title: string; count: number } | null>(null);

async function deleteTag(tagId: Id): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready') return;
  const deletion = tagDeletion(current.replica.state(), current.me, tagId);
  if (deletion.kind === 'none') return;
  if (deletion.kind === 'used') {
    tagToDelete.value = { id: tagId, title: deletion.title, count: deletion.count };
    confirmingTag.value = true;
    return;
  }
  await leavePage(tagPresetId(tagId));
  const result = await current.undo.edit(notices.tagDeleted(deletion.title), (options) =>
    current.replica.deleteTag(tagId, options),
  );
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
}

/** Confirmed: deleted at once, without Undo. */
async function deleteUsedTag(tagId: Id): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready') return;
  await leavePage(tagPresetId(tagId));
  const result = await current.replica.deleteTag(tagId);
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
}

/** After leaving the list, it is gone from the device: go to the user's own tasks. */
async function goHome(): Promise<void> {
  await router.push('/');
}
</script>
