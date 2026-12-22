<template>
  <q-form class="q-px-md" @submit="createList">
    <q-input
      v-model="title"
      dense
      autofocus
      :placeholder="$t('layout.newList')"
      :aria-label="$t('layout.newList')"
      @keydown.escape="emit('done')"
      :error="error !== null"
      :error-message="error === null ? undefined : $t(error)"
    />
  </q-form>
</template>

<script setup lang="ts">
import { listPresetId } from '@tdl/domain';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useApp } from '@/composables/useApp.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { rememberedPath } from '@/shell/navigation.ts';

// Creates a list, then opens it. Under the Lists heading's +, in the sidebar and in Browse on
// phones; Escape closes it, as does creating the list.
const emit = defineEmits<{ done: [] }>();
const { state, controller } = useApp();
const router = useRouter();

const title = ref('');
const error = ref<string | null>(null);

async function createList(): Promise<void> {
  if (state.value.kind !== 'ready') return;
  const typed = title.value;
  const result = await state.value.replica.createList(typed);
  if (!result.ok) {
    error.value = errorKey(result.errors[0]?.code ?? 'unknown');
    return;
  }
  // Keep anything typed while the list was being created.
  if (title.value === typed) title.value = '';
  error.value = null;
  emit('done');
  await router.push(rememberedPath(listPresetId(result.value), controller.settings()));
}
</script>
