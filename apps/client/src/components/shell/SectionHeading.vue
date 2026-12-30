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
      :aria-expanded="to === undefined ? String(expanded) : undefined"
      :to="to"
      @click="add"
    >
      <q-tooltip>{{ addLabel }}</q-tooltip>
    </q-btn>
  </q-item-label>
</template>

<script setup lang="ts">
// A sidebar section's heading, with + to add one: a link (`to`), or a button that emits `add`.
const props = defineProps<{
  label: string;
  addLabel: string;
  to?: string | undefined;
  expanded?: boolean;
}>();
const emit = defineEmits<{ add: [] }>();

function add(): void {
  if (props.to === undefined) emit('add');
}
</script>
