<template>
  <!-- One option of search (SearchDialog): a task, a list, a tag, a saved preset, a command, or "Add task ‹text›". -->
  <template v-if="row.kind === 'task'">
    <q-item-section side>
      <q-icon
        :name="row.done ? 'check_circle' : 'radio_button_unchecked'"
        size="xs"
        :aria-label="row.done ? $t('search.done') : undefined"
      />
    </q-item-section>
    <q-item-section>
      <q-item-label :class="{ 'text-grey-6': row.done }">
        <MarkedText :text="row.title" :ranges="row.titleRanges" />
      </q-item-label>
      <q-item-label v-if="row.excerpt !== null" caption class="ellipsis">
        <MarkedText :text="row.excerpt.text" :ranges="row.excerpt.ranges" />
      </q-item-label>
    </q-item-section>
    <q-item-section v-if="row.listTitle !== null" side class="text-caption">
      {{ row.listTitle }}
    </q-item-section>
  </template>

  <template v-else-if="row.kind === 'list' || row.kind === 'tag' || row.kind === 'saved'">
    <q-item-section side>
      <q-icon
        :name="row.icon"
        size="xs"
        :style="row.color === null ? undefined : { color: row.color }"
      />
    </q-item-section>
    <q-item-section>
      <q-item-label><MarkedText :text="row.title" :ranges="row.titleRanges" /></q-item-label>
    </q-item-section>
  </template>

  <template v-else-if="row.kind === 'command'">
    <q-item-section>
      <q-item-label><MarkedText :text="row.label" :ranges="row.labelRanges" /></q-item-label>
      <q-item-label v-if="row.placeholder" caption>{{ $t('commands.notBuilt') }}</q-item-label>
    </q-item-section>
    <q-item-section v-if="row.shortcut !== null" side>
      <kbd class="shortcut text-caption">
        {{ row.shortcut }}
      </kbd>
    </q-item-section>
  </template>

  <template v-else>
    <q-item-section side>
      <q-icon name="add" size="xs" color="primary" />
    </q-item-section>
    <q-item-section class="text-primary">
      {{ $t('search.addTask', { text: row.text }) }}
    </q-item-section>
    <q-item-section v-if="row.shortcut !== null" side>
      <kbd class="shortcut text-caption">
        {{ row.shortcut }}
      </kbd>
    </q-item-section>
  </template>
</template>

<script setup lang="ts">
import MarkedText from '@/components/MarkedText.vue';
import type { SearchRow } from '@/display/search-display.ts';

defineProps<{ row: SearchRow }>();
</script>

<style scoped>
/* A key, as in the wireframe: outlined, small. */
.shortcut {
  border: 1px solid currentColor;
  border-radius: 4px;
  padding: 0 5px;
  font-family: inherit;
  opacity: 0.8;
}
</style>
