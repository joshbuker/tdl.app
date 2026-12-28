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
import { notices } from '@/shell/notices.ts';

// Creates a list (held with an Undo notice), then opens it, unless the user
// has gone elsewhere meanwhile. Under the Lists heading's +, in the sidebar and in Browse on
// phones; Escape closes it, as does creating the list.
const emit = defineEmits<{ done: [] }>();
const { state, controller } = useApp();
const router = useRouter();

const title = ref('');
const error = ref<string | null>(null);

async function createList(): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready') return;
  const typed = title.value;
  // Storing the list can take a moment on a slow device: whoever goes elsewhere meanwhile stays
  // there, also when they choose the page that is already open.
  let wentElsewhere = false;
  const stopWatching = router.afterEach(() => {
    wentElsewhere = true;
  });
  const result = await current.undo
    .edit(notices.listCreated(typed.trim()), (options) =>
      current.replica.createList(typed, options),
    )
    .finally(stopWatching);
  if (!result.ok) {
    error.value = errorKey(result.errors[0]?.code ?? 'unknown');
    return;
  }
  // Keep anything typed while the list was being created.
  if (title.value === typed) title.value = '';
  error.value = null;
  emit('done');
  if (wentElsewhere) return;
  await router.push(rememberedPath(listPresetId(result.value), controller.settings()));
}
</script>
