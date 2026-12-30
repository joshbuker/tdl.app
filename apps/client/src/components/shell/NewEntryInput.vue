<template>
  <q-form class="q-px-md" @submit="create">
    <q-input
      v-model="title"
      dense
      autofocus
      :placeholder="$t(kinds.newKey)"
      :aria-label="$t(kinds.newKey)"
      @keydown.escape="emit('done')"
      :error="error !== null"
      :error-message="error === null ? undefined : $t(error)"
    />
  </q-form>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useApp } from '@/composables/useApp.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { ENTRY_KINDS, type RecordKindName } from '@/shell/entry-kinds.ts';
import { rememberedPath } from '@/shell/navigation.ts';

// Creates a list or tag (held with an Undo notice), then opens it, unless the user
// has gone elsewhere meanwhile. Under its heading's +, in the sidebar and in Browse on
// phones; Escape closes it, as does creating it.
const props = defineProps<{ kind: RecordKindName }>();
const emit = defineEmits<{ done: [] }>();
const kinds = computed(() => ENTRY_KINDS[props.kind]);
const { state, controller } = useApp();
const router = useRouter();

const title = ref('');
const error = ref<string | null>(null);

async function create(): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready') return;
  const typed = title.value;
  // Storing it can take a moment on a slow device: whoever goes elsewhere meanwhile stays
  // there, also when they choose the page that is already open.
  let wentElsewhere = false;
  const stopWatching = router.afterEach(() => {
    wentElsewhere = true;
  });
  const result = await current.undo
    .edit(kinds.value.notices.created(typed.trim()), (options) =>
      kinds.value.create(current.replica, typed, options),
    )
    .finally(stopWatching);
  if (!result.ok) {
    error.value = errorKey(result.errors[0]?.code ?? 'unknown');
    return;
  }
  // Keep anything typed while it was being created.
  if (title.value === typed) title.value = '';
  error.value = null;
  emit('done');
  if (wentElsewhere) return;
  await router.push(rememberedPath(kinds.value.presetId(result.value), controller.settings()));
}
</script>
