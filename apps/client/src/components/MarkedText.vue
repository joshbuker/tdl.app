<template>
  <span
    ><template v-for="(part, i) in parts" :key="i"
      ><mark v-if="part.marked" class="text-primary bg-transparent">{{ part.text }}</mark
      ><template v-else>{{ part.text }}</template></template
    ></span
  >
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { markedParts, type Ranges } from '@/display/search-display.ts';

// Text with parts marked, e.g. the words search matched.
const props = defineProps<{ text: string; ranges: Ranges }>();
const parts = computed(() => markedParts(props.text, props.ranges));
</script>
