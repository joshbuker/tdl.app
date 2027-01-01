<template>
  <span
    class="list-chip row items-center no-wrap"
    :style="{ background: list.color, color: list.textColor }"
  >
    <q-icon :name="list.icon" size="14px" class="q-mr-xs" /><span class="ellipsis">{{
      list.title
    }}</span>
  </span>
</template>

<script setup lang="ts">
import type { ListChip } from '@/display/task-display.ts';

/** A list's chip on a task's row: its icon and title on its colour. */
defineProps<{ list: ListChip }>();
</script>

<style scoped>
.list-chip {
  max-width: min(12rem, 30vw);
  border-radius: 4px;
  padding: 0 6px;
  font-size: 12px;
  line-height: 20px;
}
</style>
