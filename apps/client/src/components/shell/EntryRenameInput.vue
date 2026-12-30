<template>
  <q-form class="q-px-md" @submit="submit">
    <q-input
      :model-value="edit.typed"
      dense
      autofocus
      :aria-label="$t('listMenu.renameLabel', { title })"
      :error="edit.error !== null"
      :error-message="edit.error === null ? undefined : $t(edit.error)"
      @update:model-value="(value) => edit.type(String(value ?? ''))"
      @keydown.escape.prevent="cancel"
      @blur="leave"
    />
  </q-form>
</template>

<script setup lang="ts">
import type { Id, Validated } from '@tdl/domain';
import { reactive } from 'vue';
import { useApp } from '@/composables/useApp.ts';
import { useSaveBeforeLogOut } from '@/composables/useSaveWhenHidden.ts';
import { TitleEdit } from '@/forms/title-edit.ts';
import { ENTRY_KINDS, type EntryKindName } from '@/shell/entry-kinds.ts';

// A list's, tag's or saved preset's title, renamed in place of its entry in the sidebar or Browse (its ⋮ menu's
// Rename): Enter or leaving the field saves it, held with an Undo notice; Escape leaves it as it was.
const props = defineProps<{ kind: EntryKindName; entryId: Id; title: string }>();
const emit = defineEmits<{ done: [] }>();
const { state, controller } = useApp();

// It never follows changes made elsewhere, so it always starts from the title it opened with.
const opened =
  state.value.kind === 'ready'
    ? ENTRY_KINDS[props.kind].titleWriter(state.value.replica, state.value.me, props.entryId)
    : null;
const edit = reactive(new TitleEdit(props.title, () => opened));
let closed = false;

async function save(title: string, basedOn: Id | null): Promise<Validated<unknown>> {
  const current = state.value;
  if (current.kind !== 'ready') return { ok: false, errors: [] };
  const kind = ENTRY_KINDS[props.kind];
  return current.undo.edit(kind.notices.renamed(title.trim()), (options) =>
    kind.rename({ controller, replica: current.replica }, props.entryId, title, basedOn, options),
  );
}

/** Closes once the title is saved (or unchanged); an error keeps the field open. */
async function finish(commit: () => Promise<void>): Promise<void> {
  if (closed) return;
  await commit();
  if (edit.error !== null || closed) return;
  closed = true;
  emit('done');
}

function cancel(): void {
  closed = true;
  emit('done');
}

const submit = (): Promise<void> => finish(() => edit.commit(save));
const leave = (): Promise<void> => finish(() => edit.blur(save));
useSaveBeforeLogOut(() => edit.commitOrFail(save));
</script>
