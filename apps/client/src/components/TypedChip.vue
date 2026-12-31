<template>
  <span class="chip row items-center no-wrap" :class="{ typed: typed !== null }">
    <slot />
    <q-btn
      v-if="typed !== null"
      flat
      round
      dense
      icon="close"
      size="8px"
      class="keep"
      :aria-label="renderText($t, keepLabel(text, typed))"
      @click="emit('keep', typed)"
    />
  </span>
</template>

<script setup lang="ts">
import type { TitlePart } from '@tdl/domain';
import { renderText } from '@/display/date-text.ts';
import { keepLabel } from '@/display/title-parts.ts';

// A chip (the slot, a button) for a value of a task being typed. When its value was typed in the
// title, it has a ✕ that leaves those words in the title. The button is the same one either way,
// so a picker it opened can give focus back to it.
defineProps<{
  /** Where the value is in the title, or null when it was picked. */
  typed: TitlePart | null;
  /** The whole title, for the ✕'s label. */
  text: string;
}>();
const emit = defineEmits<{ keep: [part: TitlePart] }>();
</script>

<style scoped>
.typed {
  border: 1px solid var(--q-primary);
  border-radius: 28px;
  padding-right: 2px;
}

/* Long text ends in "…", and the ✕ stays whole. */
.chip > :first-child {
  min-width: 0;
}

/* At least 24 px to tap (WCAG 2.2). */
.keep {
  flex: none;
  min-width: 24px;
  min-height: 24px;
}
</style>
