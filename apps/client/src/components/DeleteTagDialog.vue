<template>
  <q-dialog
    :model-value="modelValue"
    aria-labelledby="delete-tag-message"
    @update:model-value="(open: boolean) => emit('update:modelValue', open)"
    @hide="emit('hidden')"
  >
    <q-card style="max-width: 420px">
      <q-card-section id="delete-tag-message">
        {{ $t('deleteTag.message', { title, count }, count) }}
      </q-card-section>
      <q-card-actions align="right">
        <q-btn v-close-popup autofocus flat no-caps :label="$t('deleteTag.cancel')" />
        <q-btn
          v-close-popup
          unelevated
          no-caps
          color="negative"
          :label="$t('deleteTag.delete')"
          @click="emit('delete')"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
// Asks before deleting a tag that `count` tasks have (the Trash included), as it can't be undone.
// Cancel has focus first.
defineProps<{ modelValue: boolean; title: string; count: number }>();
const emit = defineEmits<{
  'update:modelValue': [open: boolean];
  delete: [];
  /** It has closed, and given focus back. */
  hidden: [];
}>();
</script>
