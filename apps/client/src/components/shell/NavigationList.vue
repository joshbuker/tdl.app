<template>
  <q-list ref="list" dense>
    <NavigationEntry
      v-for="entry in sections.presets"
      :key="entry.key"
      :entry="entry"
      :data-entry="entry.key"
    />

    <EntrySection
      kind="saved"
      :entries="sections.savedFilters"
      :add-to="sections.add.savedFilters.path"
      @delete="deleteSavedPreset"
    />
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
    @hidden="moveFocusOn"
  />
</template>

<script setup lang="ts">
import {
  listPresetId,
  savedPresetId,
  tagPresetId,
  type Id,
  type PresetId,
  type ShareTarget,
} from '@tdl/domain';
import { QList } from 'quasar';
import { nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DeleteTagDialog from '@/components/DeleteTagDialog.vue';
import ShareDialog from '@/components/ShareDialog.vue';
import EntrySection from '@/components/shell/EntrySection.vue';
import NavigationEntry from '@/components/shell/NavigationEntry.vue';
import { useApp } from '@/composables/useApp.ts';
import { useInvitations } from '@/composables/useInvitations.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { listDeletion, tagDeletion } from '@/display/delete-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { deleteSaved } from '@/forms/saved-presets.ts';
import { tagDeletionError } from '@/forms/delete-tag.ts';
import {
  entryAfterDeleting,
  entryId,
  rememberedPath,
  type SidebarSections,
} from '@/shell/navigation.ts';
import type { EntryKindName } from '@/shell/entry-kinds.ts';
import { notices } from '@/shell/notices.ts';

// The sidebar's entries, also shown by Browse on phones: each section under a small heading with
// + to add one, as in the navigation wireframe. Those the user makes share EntrySection.
const props = defineProps<{ sections: SidebarSections }>();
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

// Deleting one from its ⋮ takes the ⋮, and focus with it: focus moves to another entry of its
// section, or the section's +, or, where the app goes to Today, to Today's entry, as when going
// there from here.

const list = ref<QList | null>(null);
/** The entry being deleted, and what gets focus once it's gone. */
let deleting: { entry: string; next: string } | null = null;

function noteDeleting(kind: EntryKindName, id: Id): void {
  const { lists, tags, savedFilters } = props.sections;
  const entries = { list: lists, tag: tags, saved: savedFilters }[kind];
  const next = entryAfterDeleting(entries.map(entryId), id);
  deleting = {
    entry: `[data-${kind}-id="${id}"]`,
    next:
      next === null ? `[data-section="${kind}"] :is(button, a)` : `[data-${kind}-id="${next}"] a`,
  };
}

/** Once the entry has gone, and focus with it: a dialog that asked first holds it until it has closed. */
async function moveFocusOn(): Promise<void> {
  await nextTick();
  const shown = list.value?.$el as HTMLElement | undefined;
  const active = document.activeElement;
  if (deleting === null || shown === undefined || shown.querySelector(deleting.entry) !== null)
    return;
  if (active !== null && active !== document.body) return;
  shown.querySelector<HTMLElement>(deleting.next)?.focus();
  deleting = null;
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
  noteDeleting('list', listId);
  await leavePage(listPresetId(listId));
  const result = await current.undo.edit(
    notices.listDeleted(deletion.title, deletion.count),
    (options) => current.replica.trashList(listId, options),
  );
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
  await moveFocusOn();
}

/** On the preset's own page, goes to Today, before what the page shows is deleted. */
async function leavePage(preset: PresetId): Promise<void> {
  if (route.params.presetId !== preset) return;
  await router.push(rememberedPath('today', controller.settings()));
  if (deleting !== null) deleting.next = '[data-entry="today"]';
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
  noteDeleting('tag', tagId);
  await leavePage(tagPresetId(tagId));
  const result = await current.undo.edit(notices.tagDeleted(deletion.title), (options) =>
    current.replica.deleteTag(tagId, options),
  );
  showTagError(tagDeletionError(current.replica.state(), tagId, result));
  await moveFocusOn();
}

function showTagError(key: string | null): void {
  if (key !== null) showNotice.error({ key });
}

/** Confirmed: deleted at once, without Undo. */
async function deleteUsedTag(tagId: Id): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready') return;
  noteDeleting('tag', tagId);
  await leavePage(tagPresetId(tagId));
  const result = await current.replica.deleteTag(tagId);
  showTagError(tagDeletionError(current.replica.state(), tagId, result));
  await moveFocusOn();
}

/** Deletes a saved preset, held with an Undo notice. On its own page, the app goes to Today first. */
async function deleteSavedPreset(id: Id): Promise<void> {
  const current = state.value;
  const saved = controller.settings().saved.get(id);
  if (current.kind !== 'ready' || saved === undefined) return;
  noteDeleting('saved', id);
  await leavePage(savedPresetId(id));
  const result = await current.undo.edit(notices.savedDeleted(saved.title), (options) =>
    deleteSaved(controller, id, options),
  );
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
  await moveFocusOn();
}

/** After leaving the list, it is gone from the device: go to the user's own tasks. */
async function goHome(): Promise<void> {
  await router.push('/');
}
</script>
