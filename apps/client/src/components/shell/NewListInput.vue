<template>
  <q-form class="q-px-md" @submit="createList">
    <q-input
      v-model="title"
      dense
      :label="$t('layout.newList')"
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

// Creates a list, then opens it. In the sidebar, and in Browse on phones.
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
  await router.push(rememberedPath(listPresetId(result.value), controller.settings()));
}
</script>
