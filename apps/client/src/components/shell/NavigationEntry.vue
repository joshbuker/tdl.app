<template>
  <!-- Dense here too, as the list rows wrap it beside their ⋮ and q-list only styles its children. -->
  <!-- A preset's is marked as open on any of its pages, not only the one it goes to. -->
  <q-item clickable dense :to="entry.path" :active="open ? true : null">
    <q-item-section side>
      <q-icon :name="entry.icon" :style="color === undefined ? undefined : { color }" />
    </q-item-section>
    <q-item-section>
      <div>
        {{ entry.labelKey === null ? entry.label : $t(entry.labelKey) }}
        <!-- Its preset differs from its defaults: a dot, and in words for screen readers. -->
        <template v-if="entry.changed">
          <span class="dot text-changed" aria-hidden="true"></span>
          <span class="visually-hidden">{{ $t('nav.changed') }}</span>
        </template>
      </div>
    </q-item-section>
    <q-item-section v-if="count > 0 && nextUp" side>
      <!-- Plain grey, as in the navigation wireframe; read out as "3 next up". -->
      <q-item-label caption class="next-up-count">
        <span aria-hidden="true">{{ count }}</span>
        <span class="visually-hidden">{{ $t('nav.nextUpCount', { count }, count) }}</span>
      </q-item-label>
    </q-item-section>
    <q-item-section v-else-if="count > 0" side>
      <q-badge color="negative" :label="count" />
    </q-item-section>
  </q-item>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { isOpenEntry, presetOfRoute, type SidebarEntry } from '@/shell/navigation.ts';

// One place in the sidebar or Browse: its icon (tinted with `color`, for a list or tag), its name,
// and a count when there is one: a red badge that asks for attention (e.g. invitations), or with
// `nextUp`, a list's or tag's plain count of next-up tasks. No count shows when it's zero.
const props = withDefaults(
  defineProps<{
    entry: SidebarEntry;
    count?: number;
    color?: string | undefined;
    nextUp?: boolean;
  }>(),
  { count: 0, color: undefined, nextUp: false },
);
const route = useRoute();
const open = computed(() => isOpenEntry(props.entry, presetOfRoute(route.params)));
</script>

<style scoped>
.dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  vertical-align: middle;
}

/* A grey that keeps 4.5:1, on the open entry too: Quasar dims a caption at an item's side twice. */
.q-item__label.next-up-count {
  color: #5f5f64;
}

.body--dark .q-item__label.next-up-count {
  color: #a1a1a6;
}
</style>
