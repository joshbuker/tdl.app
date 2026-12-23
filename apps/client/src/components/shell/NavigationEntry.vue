<template>
  <!-- Dense here too, as the list rows wrap it beside their ⋮ and q-list only styles its children. -->
  <q-item clickable dense :to="entry.path">
    <q-item-section side>
      <q-icon :name="entry.icon" :style="color === undefined ? undefined : { color }" />
    </q-item-section>
    <q-item-section>{{
      entry.labelKey === null ? entry.label : $t(entry.labelKey)
    }}</q-item-section>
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
import type { SidebarEntry } from '@/shell/navigation.ts';

// One place in the sidebar or Browse: its icon (tinted with `color`, for a list), its name, and a
// count when there is one: a red badge that asks for attention (e.g. invitations), or with
// `nextUp`, a list's plain count of next-up tasks. No count shows when it's zero.
withDefaults(
  defineProps<{
    entry: SidebarEntry;
    count?: number;
    color?: string | undefined;
    nextUp?: boolean;
  }>(),
  { count: 0, color: undefined, nextUp: false },
);
</script>

<style scoped>
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
