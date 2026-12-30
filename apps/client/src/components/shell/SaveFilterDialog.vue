<template>
  <q-dialog v-model="shown" aria-labelledby="save-filter-title" @hide="focusRowIfLost">
    <q-card class="full-width save-filter">
      <q-form @submit="save">
        <q-card-section class="q-pb-none">
          <h2 id="save-filter-title" class="text-subtitle1 text-weight-bold q-my-none">
            {{ $t('saveFilter.title') }}
          </h2>
        </q-card-section>
        <q-card-section class="q-pb-none">
          <q-input
            v-model="title"
            autofocus
            outlined
            dense
            autocomplete="off"
            :label="$t('saveFilter.name')"
            :error="error !== null"
            :error-message="error === null ? undefined : $t(error)"
            @update:model-value="error = null"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn v-close-popup flat no-caps :label="$t('saveFilter.cancel')" />
          <q-btn
            type="submit"
            unelevated
            no-caps
            color="secondary"
            :loading="saving"
            :label="$t('saveFilter.save')"
          />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import type { PresetId } from '@tdl/domain';
import { ref, watch } from 'vue';
import { useApp } from '@/composables/useApp.ts';
import { useMakeSaved } from '@/composables/useSavedFilters.ts';
import { saveFilterRequest } from '@/composables/useShellRequests.ts';
import { focusRowIfLost } from '@/shell/focus-row.ts';
import { saveAsNew } from '@/forms/saved-presets.ts';

// Asks for the name to keep a preset's filters and sorts under, as a saved preset of the user's own
// (Filtering and sorting), which then opens.
const { controller } = useApp();
const makeSaved = useMakeSaved();

const shown = ref(false);
const preset = ref<PresetId | null>(null);
const title = ref('');
const error = ref<string | null>(null);
const saving = ref(false);

watch(saveFilterRequest, (request) => {
  if (request === null) return;
  saveFilterRequest.value = null;
  preset.value = request.preset;
  title.value = '';
  error.value = null;
  shown.value = true;
});

async function save(): Promise<void> {
  const from = preset.value;
  if (from === null || saving.value) return;
  const typed = title.value;
  saving.value = true;
  error.value = await makeSaved(typed, (options) => saveAsNew(controller, from, typed, options));
  saving.value = false;
  if (error.value === null) shown.value = false;
}
</script>

<style scoped>
.save-filter {
  max-width: 360px;
}
</style>
