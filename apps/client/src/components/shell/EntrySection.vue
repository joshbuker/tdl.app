<template>
  <SectionHeading
    :data-section="kind"
    :label="$t(kinds.headingKey)"
    :add-label="$t(kinds.newKey)"
    :expanded="kind === 'saved' ? undefined : adding"
    @add="add"
  />
  <NewEntryInput v-if="adding && kind !== 'saved'" :kind="kind" @done="adding = false" />
  <!-- Each can be dragged to a new place; Move up and Move down in its ⋮ do the same. -->
  <div
    v-for="(entry, index) in entries"
    :key="entry.key"
    class="entry row no-wrap items-center"
    :class="dropClass(index)"
    v-bind="{ [`data-${kind}-id`]: entryId(entry) }"
    :draggable="renaming === entryId(entry) ? 'false' : 'true'"
    @dragstart="startDrag($event, entryId(entry))"
    @dragover="overDrop($event, index)"
    @dragleave="dropIndex = null"
    @drop="drop($event, index)"
    @dragend="endDrag"
  >
    <EntryRenameInput
      v-if="renaming === entryId(entry)"
      class="col"
      :kind="kind"
      :entry-id="entryId(entry)"
      :title="entry.label ?? ''"
      @done="doneRenaming(entryId(entry))"
    />
    <template v-else>
      <NavigationEntry
        class="col"
        :entry="entry"
        :color="'color' in entry ? entry.color : undefined"
        :count="'count' in entry ? entry.count : 0"
        next-up
      />
      <EntryMenu
        :entry="entry"
        :first="index === 0"
        :last="index === entries.length - 1"
        @rename="renaming = entryId(entry)"
        @style="openStyle(entryId(entry))"
        @share="emit('share', entryId(entry))"
        @move="(by) => move(entry, by)"
        @delete="emit('delete', entryId(entry))"
      />
    </template>
  </div>
  <EntryStyleDialog
    v-if="styleId !== null && kind !== 'saved'"
    v-model="styling"
    :kind="kind"
    :entry-id="styleId"
  />
</template>

<script setup lang="ts">
import { moveInOrder, type Id } from '@tdl/domain';
import { computed, nextTick, ref, watch } from 'vue';
import EntryMenu from '@/components/EntryMenu.vue';
import EntryStyleDialog from '@/components/EntryStyleDialog.vue';
import EntryRenameInput from '@/components/shell/EntryRenameInput.vue';
import NavigationEntry from '@/components/shell/NavigationEntry.vue';
import NewEntryInput from '@/components/shell/NewEntryInput.vue';
import SectionHeading from '@/components/shell/SectionHeading.vue';
import { useApp } from '@/composables/useApp.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { newEntryRequest, newFilterRequest } from '@/composables/useShellRequests.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { ENTRY_KINDS, type EntryKindName } from '@/shell/entry-kinds.ts';
import { entryId, movedListOrder, type OwnEntry } from '@/shell/navigation.ts';

// The user's lists, tags or saved presets in the sidebar and Browse: a heading with + to add one,
// then each with its count and a ⋮ menu. They can be reordered, renamed in place, and given a colour
// and icon here; sharing and deleting are the parent's, as they differ between them.
const props = defineProps<{ kind: EntryKindName; entries: OwnEntry[] }>();
const emit = defineEmits<{ share: [id: Id]; delete: [id: Id] }>();
const { state, controller } = useApp();
const showNotice = useNotices();

const kinds = computed(() => ENTRY_KINDS[props.kind]);

/** Whether the field for a new one shows, under the heading. */
const adding = ref(false);

/** A list or a tag needs only a name; a saved preset, a dialog. */
function add(): void {
  if (props.kind === 'saved') newFilterRequest.value = { at: Date.now() };
  else adding.value = !adding.value;
}

// The palette's New list or New tag: the field opens, here or, on phones, in Browse as it shows
// (just after).
watch(
  newEntryRequest,
  (request) => {
    if (request?.kind === props.kind && Date.now() - request.at < 2000) adding.value = true;
  },
  { immediate: true },
);

// Order: Move up, Move down and dragging each save the user's order, held with an Undo notice.

async function saveOrder(entry: OwnEntry, order: Id[] | null): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready' || order === null) return;
  const { notices, orderField } = kinds.value;
  const result = await current.undo.edit(notices.moved(entry.label ?? ''), (options) =>
    controller.setAccountSetting(orderField, order, options),
  );
  if (!result.ok) showNotice.error({ key: errorKey(result.errors[0]?.code ?? 'unknown') });
}

const savedOrder = (): Id[] => controller.settings()[kinds.value.orderField];

function move(entry: OwnEntry, by: -1 | 1): Promise<void> {
  const shown = props.entries.map((other) => ({ id: entryId(other) }));
  return saveOrder(entry, movedListOrder(savedOrder(), shown, entryId(entry), by));
}

const dragging = ref<Id | null>(null);
const dropIndex = ref<number | null>(null);

function startDrag(event: DragEvent, id: Id): void {
  dragging.value = id;
  if (event.dataTransfer !== null) event.dataTransfer.effectAllowed = 'move';
}

/** Only within the section: a list dragged over the tags has nowhere to go there. */
function overDrop(event: DragEvent, index: number): void {
  if (dragging.value === null) return;
  event.preventDefault();
  dropIndex.value = index;
}

/** Dropped on another: the dragged one takes its place. */
async function drop(event: DragEvent, index: number): Promise<void> {
  const id = dragging.value;
  endDrag();
  if (id === null) return;
  event.preventDefault();
  const ids = props.entries.map(entryId);
  const entry = props.entries.find((other) => entryId(other) === id);
  if (entry === undefined || ids.indexOf(id) === index) return;
  await saveOrder(entry, moveInOrder(savedOrder(), ids, id, index));
}

function endDrag(): void {
  dragging.value = null;
  dropIndex.value = null;
}

/** Where the dragged one would go: above the one it's over when moving up, below when down. */
function dropClass(index: number): string | undefined {
  if (dropIndex.value !== index || dragging.value === null) return undefined;
  const from = props.entries.findIndex((entry) => entryId(entry) === dragging.value);
  if (from === index) return undefined;
  return from > index ? 'drop-above' : 'drop-below';
}

// Rename: the entry becomes a field; once it closes, focus goes back to its ⋮.

const renaming = ref<Id | null>(null);

async function doneRenaming(id: Id): Promise<void> {
  renaming.value = null;
  await nextTick();
  document.querySelector<HTMLElement>(`[data-entry-menu="${id}"]`)?.focus();
}

// The dialog lives here, not in the entry, so it stays open if the entry leaves the sidebar.

const styling = ref(false);
const styleId = ref<Id | null>(null);

function openStyle(id: Id): void {
  styleId.value = id;
  styling.value = true;
}
</script>

<style scoped>
.entry {
  padding-right: 4px;
}

.drop-above {
  box-shadow: inset 0 2px 0 var(--q-primary);
}

.drop-below {
  box-shadow: inset 0 -2px 0 var(--q-primary);
}
</style>
