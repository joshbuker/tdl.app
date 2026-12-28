<template>
  <!-- A group, so a screen reader says these are the task's tags. -->
  <span role="group" :aria-label="$t('tags.title')" class="tag-chips row">
    <span
      v-for="tag in chips.shown"
      :key="tag.id"
      class="tag-chip row items-center no-wrap"
      :style="{ background: tag.color, color: tag.textColor }"
    >
      <q-icon :name="tag.icon" size="14px" class="q-mr-xs" aria-hidden="true" />
      <span class="ellipsis">{{ tag.title }}</span>
    </span>
    <!-- "+2", read out as the names of the tags it stands for. -->
    <span
      v-if="chips.hidden.length > 0"
      role="img"
      class="tag-chip more"
      :aria-label="chips.hidden.join(', ')"
    >
      {{ $t('tags.more', { count: chips.hidden.length }) }}
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { limitedChips, type TagChip } from '@/display/task-display.ts';

// A task's tags as chips, each its icon and title on its colour: all of them, or the first
// `limit` and "+N" for the rest.
const props = defineProps<{ tags: TagChip[]; limit?: number | null }>();
const chips = computed(() => limitedChips(props.tags, props.limit ?? null));
</script>

<style scoped>
.tag-chips {
  gap: 4px 6px;
  min-width: 0;
}

.tag-chip {
  max-width: 12rem;
  border-radius: 4px;
  padding: 0 6px;
  font-size: 12px;
  font-weight: 400;
  line-height: 20px;
}

.tag-chip.more {
  border: 1px solid currentColor;
  line-height: 18px;
}
</style>
