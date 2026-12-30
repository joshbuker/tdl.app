<template>
  <q-item-label header class="row items-center no-wrap text-uppercase q-py-xs">
    <span class="col ellipsis">{{ label }}</span>
    <q-btn
      flat
      round
      dense
      size="12px"
      icon="add"
      :aria-label="addLabel"
      :aria-expanded="expanded === undefined ? undefined : String(expanded)"
      :aria-haspopup="expanded === undefined ? 'dialog' : undefined"
      @click="emit('add')"
    >
      <q-tooltip>{{ addLabel }}</q-tooltip>
    </q-btn>
  </q-item-label>
</template>

<script setup lang="ts">
// A sidebar section's heading, with + to add one: in a field under it (`expanded` says whether it
// shows), or in a dialog.
withDefaults(
  defineProps<{ label: string; addLabel: string; expanded?: boolean | undefined }>(),
  // Not false, as Vue would have it.
  { expanded: undefined },
);
const emit = defineEmits<{ add: [] }>();
</script>
