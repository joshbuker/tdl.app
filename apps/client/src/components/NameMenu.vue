<template>
  <div
    :id="id"
    ref="root"
    role="listbox"
    :aria-label="$t(menu.kind === 'list' ? 'titleParts.lists' : 'titleParts.tags')"
    data-back-layer="name-menu"
    class="name-menu"
    @mousedown.prevent
    @close-name-menu="emit('close')"
  >
    <q-item
      v-for="(row, index) in menu.rows"
      :id="nameRowId(id, index)"
      :key="row.kind === 'existing' ? row.id : 'create'"
      role="option"
      :aria-selected="index === menu.row"
      :class="{ chosen: index === menu.row, create: row.kind === 'create' }"
      clickable
      dense
      :tabindex="-1"
      @click="emit('pick', index)"
    >
      <q-item-section side>
        <q-icon
          v-if="row.kind === 'existing'"
          :name="row.icon"
          :style="{ color: row.color }"
          size="20px"
          aria-hidden="true"
        />
        <q-icon v-else name="add" size="20px" aria-hidden="true" />
      </q-item-section>
      <q-item-section>
        <q-item-label lines="1">{{
          row.kind === 'existing'
            ? row.title
            : $t(menu.kind === 'list' ? 'titleParts.createList' : 'titleParts.createTag', {
                title: row.title,
              })
        }}</q-item-label>
      </q-item-section>
      <q-item-section v-if="row.kind === 'existing' && row.owner !== null" side class="owner">
        <!-- Not Quasar's `caption`, which fades a side section's faded text a second time. -->
        <q-item-label class="text-caption muted" lines="1">{{ row.owner }}</q-item-label>
      </q-item-section>
    </q-item>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import type { NameMenuView } from '@/composables/useTitleDetails.ts';
import { nameRowId } from '@/forms/name-menu.ts';

// The lists or tags for a name being typed in a title (forms/name-menu.ts). Focus stays in the
// title: its keys move through this, and a press here doesn't take it.
const props = defineProps<{ id: string; menu: NameMenuView }>();
const emit = defineEmits<{
  pick: [row: number];
  /** Android's Back (boot/back-button.ts). */
  close: [];
}>();

const root = ref<HTMLElement | null>(null);

// Whole where it opens, and as more names match: under a title of several lines in larger text, it
// could be behind a phone's keyboard.
const showAll = (): void => {
  root.value?.scrollIntoView({ block: 'nearest' });
};
onMounted(showAll);
watch(() => props.menu.rows.length, showAll, { flush: 'post' });

watch(
  () => props.menu.row,
  (row) => {
    if (row !== null) root.value?.children[row]?.scrollIntoView({ block: 'nearest' });
  },
  { flush: 'post' },
);
</script>

<style scoped>
.name-menu {
  max-height: min(40dvh, 15rem);
  overflow-y: auto;
}

.name-menu .q-item {
  min-height: 38px;
}

.name-menu .chosen {
  background: rgb(0 102 204 / 14%);
}

.body--dark .name-menu .chosen {
  background: #2f4a8a;
}

.create {
  color: var(--q-primary);
}

/* The dark theme's blue is too dark on the chosen row's. */
.body--dark .name-menu .chosen.create {
  color: #a8c8ff;
}

.create:not(:first-child) {
  border-top: 1px solid rgb(128 128 128 / 40%);
}

.owner {
  max-width: 45%;
}
</style>
