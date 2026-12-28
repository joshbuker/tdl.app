<template>
  <!-- A long title is cut short, never the count after it. -->
  <div class="row no-wrap text-caption muted">
    <span class="ellipsis">{{ $t('task.idealAfter', { title: hint.title }) }}</span>
    <!-- "+1", read out as "and 1 more". -->
    <span
      v-if="hint.more > 0"
      role="img"
      class="more"
      :aria-label="$t('task.idealAfterMoreLabel', { count: hint.more })"
      >{{ $t('task.idealAfterMore', { count: hint.more }) }}</span
    >
  </div>
</template>

<script setup lang="ts">
import type { IdealAfter } from '@/display/task-display.ts';

/** "Ideally after Buy paint +1", under a task's title: its soft prerequisites still open. */
defineProps<{ hint: IdealAfter }>();
</script>

<style scoped>
.more {
  flex: none;
  margin-left: 4px;
}
</style>
