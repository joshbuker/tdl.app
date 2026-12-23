<template>
  <q-dialog
    :model-value="modelValue"
    aria-labelledby="edit-reason-title"
    @update:model-value="(open: boolean) => emit('update:modelValue', open)"
    @before-show="reason = initial"
  >
    <q-card style="min-width: 320px; width: 480px; max-width: 90vw">
      <q-form @submit="!saving && emit('save', reason)">
        <q-card-section>
          <div id="edit-reason-title" class="text-h6">{{ $t('editReason.title') }}</div>
          <div class="text-caption text-grey">{{ $t('editReason.subtitle', { title }) }}</div>
        </q-card-section>
        <q-card-section class="q-pt-none">
          <q-input
            v-model="reason"
            type="textarea"
            autogrow
            outlined
            autofocus
            :label="$t('editReason.reason')"
            :error="error !== null"
            :error-message="error === null ? undefined : $t(error)"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn v-close-popup flat :label="$t('editReason.cancel')" />
          <q-btn type="submit" color="secondary" :loading="saving" :label="$t('editReason.save')" />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';

/**
 * Edits a link's reason (Link tasks spec). It starts from `initial` each time it opens; Save
 * emits the text, and the caller closes it once the edit is held. While `saving`, Save does
 * nothing more.
 */
defineProps<{
  modelValue: boolean;
  /** The linked task's title, to say which link this is. */
  title: string;
  initial: string;
  /** Translation key of why the last save failed, if it did. */
  error: string | null;
  saving: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [open: boolean]; save: [reason: string] }>();
const reason = ref('');
</script>
