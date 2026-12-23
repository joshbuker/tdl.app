<template>
  <q-form @submit="commit">
    <q-input
      v-model="typed"
      :readonly="readonly"
      :label="label"
      :error="error !== null"
      :error-message="error === null ? undefined : $t(error)"
      @focus="editing = true"
      @blur="leave"
    />
  </q-form>
</template>

<script setup lang="ts">
import type { Validated } from '@tdl/domain';
import { onBeforeUnmount, ref, watch } from 'vue';
import { errorKey } from '@/forms/account-forms.ts';

// A task's or list's title. A rename is one change (Undo spec): what the user types stays here
// until they press Enter or leave the field, then `save` stores it, held with an Undo notice.
// While the field has focus or a typed title is unsaved, it doesn't follow `title`, so a change
// made elsewhere doesn't overwrite the typing.
const props = defineProps<{
  title: string;
  label: string;
  readonly?: boolean;
  save: (title: string) => Promise<Validated<unknown>>;
}>();

const typed = ref(props.title);
const editing = ref(false);
const error = ref<string | null>(null);
/** The title the field last took from `title` or saved: typing that differs is unsaved. */
let saved = props.title;
/** The title being saved, so Enter then leaving the field saves it once. */
let saving: string | null = null;

watch(
  () => props.title,
  (title) => {
    if (editing.value || typed.value !== saved) return;
    typed.value = title;
    saved = title;
    error.value = null;
  },
);

async function commit(): Promise<void> {
  const value = typed.value;
  if (props.readonly === true || value === saved || value === saving) return;
  saving = value;
  try {
    const result = await props.save(value);
    error.value = result.ok ? null : errorKey(result.errors[0]?.code ?? 'unknown');
    if (result.ok) saved = value;
  } finally {
    saving = null;
  }
}

async function leave(): Promise<void> {
  editing.value = false;
  if (typed.value !== saved || saving !== null) {
    await commit();
    return;
  }
  // Nothing typed: follow any change made elsewhere meanwhile.
  typed.value = props.title;
  saved = props.title;
}

// Going to another page saves the typed title, as leaving the field does. A title still being
// typed when the tab closes or reloads is lost, as after a crash (Undo spec, 2026-12-23).
onBeforeUnmount(() => {
  commit().catch((failure: unknown) => {
    console.error(failure);
  });
});
</script>
