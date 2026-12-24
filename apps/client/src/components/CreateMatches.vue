<template>
  <!-- Possible duplicates of the title being typed (Create a task spec): choosing one opens it. -->
  <div class="create-matches">
    <div class="text-overline text-grey-5 q-px-sm" aria-live="polite">
      {{ $t('create.matchesCount', { count: view.total }) }}
    </div>
    <div role="list" :aria-label="$t('create.matches')">
      <div v-for="row in view.rows" :key="row.taskId" role="listitem">
        <q-item
          clickable
          dense
          tag="button"
          class="full-width match"
          :aria-label="row.done ? $t('create.matchDone', { title: row.title }) : row.title"
          @click="emit('choose', row.taskId)"
        >
          <q-item-section side>
            <q-icon
              :name="row.done ? 'check_circle' : 'radio_button_unchecked'"
              size="18px"
              :color="row.done ? 'grey-6' : undefined"
            />
          </q-item-section>
          <q-item-section>
            <q-item-label :class="{ 'text-strike text-grey-5': row.done }" class="ellipsis">
              {{ row.title }}
            </q-item-label>
          </q-item-section>
          <q-item-section v-if="!compact && (row.list !== null || row.done)" side>
            <q-item-label caption>
              {{ [row.done ? $t('create.done') : null, row.list].filter(Boolean).join(' · ') }}
            </q-item-label>
          </q-item-section>
        </q-item>
      </div>
    </div>
    <div v-if="view.more > 0" class="text-caption text-grey-5 q-px-sm q-py-xs">
      {{ $t('create.more', { count: view.more }) }}
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import type { DuplicatesView } from '@/display/create-display.ts';

// The create dialog's possible duplicates: under the chips on wide screens, floating above the
// sheet on phones (`compact`, without the lists, to fit).
defineProps<{ view: DuplicatesView; compact?: boolean }>();
const emit = defineEmits<{ choose: [taskId: Id] }>();
</script>

<style scoped>
/* A button that looks like the list's other rows: no button frame, text from the start. */
.match {
  text-align: start;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}
</style>
