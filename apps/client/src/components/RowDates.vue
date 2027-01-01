<template>
  <!-- When it is planned, with ↻ and how long it lasts, then its deadline. -->
  <span v-if="lines.schedule !== null" class="row items-center no-wrap">
    <q-icon name="event" size="16px" class="q-mr-xs" aria-hidden="true" />
    <span>{{ render(lines.schedule) }}</span>
    <span
      v-if="task.repeats"
      role="img"
      class="row items-center q-ml-xs"
      :aria-label="$t('list.repeats')"
    >
      <q-icon name="repeat" size="16px" />
    </span>
    <span v-if="lines.duration !== null" class="q-ml-sm">
      {{ $t('list.lasts', { duration: render(lines.duration) }) }}
    </span>
  </span>
  <span
    v-if="lines.deadline !== null"
    class="row items-center no-wrap"
    :class="{ overdue: lines.deadline.overdue }"
    data-deadline
  >
    <q-icon name="flag" size="16px" class="q-mr-xs" aria-hidden="true" />
    <span>{{ $t(lines.deadline.labelKey, { when: render(lines.deadline.when) }) }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { renderText, type DateTextOptions, type Text } from '@/display/date-text.ts';
import { rowDateLines } from '@/display/row-dates.ts';
import type { TaskRow } from '@/display/task-display.ts';

// A task's dates on its row, in List and Tree. Without any, it shows nothing.
const props = defineProps<{ task: TaskRow; options: DateTextOptions }>();
const { t } = useI18n();
const lines = computed(() => rowDateLines(props.task, props.options));
const render = (text: Text): string => renderText(t, text);
</script>

<style scoped>
/* Red, with the word "Overdue" beside it; chosen per theme to keep 4.5:1 on the page. */
.overdue {
  color: #b00020;
  font-weight: 500;
}

.body--dark .overdue {
  color: #ff8a80;
}
</style>
