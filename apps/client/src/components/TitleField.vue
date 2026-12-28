<template>
  <q-form @submit="commit">
    <q-input
      :model-value="edit.typed"
      :readonly="readonly"
      :label="label"
      hide-bottom-space
      :error="edit.error !== null"
      :error-message="edit.error === null ? undefined : $t(edit.error)"
      @update:model-value="(value) => edit.type(String(value ?? ''))"
      @blur="blur"
    />
  </q-form>
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import { onBeforeUnmount, reactive, watch } from 'vue';
import { useSaveWhenHidden } from '@/composables/useSaveWhenHidden.ts';
import { TitleEdit, type SaveTitle } from '@/forms/title-edit.ts';

// A task's or list's title (see forms/title-edit.ts): typed here, and saved once, held with an
// Undo notice, on Enter, on leaving the field, or when the page goes away: another page, or the
// tab being hidden, closed or reloaded. A held change is kept across closing the app (Undo spec).
const props = defineProps<{
  title: string;
  label: string;
  readonly?: boolean;
  /** The operation behind the stored title now. */
  writer: () => Id | null;
  save: SaveTitle;
}>();

const edit = reactive(new TitleEdit(props.title, () => props.writer()));

watch(
  () => props.title,
  (title) => {
    edit.follow(title);
  },
);

// Read-only can't be typed in; typing from before it turned read-only still saves (TitleEdit).
const commit = (): Promise<void> => edit.commit(props.save);
const blur = (): Promise<void> => edit.blur(props.save);

useSaveWhenHidden(() => edit.commitOrFail(props.save));
onBeforeUnmount(() => {
  commit().catch((failure: unknown) => {
    console.error(failure);
  });
});
</script>
