<template>
  <!-- Links, as each page has an address; drawn as SegmentedChoice is, since both choose one of a few. -->
  <nav :aria-label="$t('layout.page')" class="pages">
    <RouterLink
      v-for="page in pages"
      :key="page"
      class="page"
      :class="{ chosen: page === current }"
      :to="presetPath(preset, page)"
      :aria-current="page === current ? 'page' : undefined"
      @click="emit('switch', page)"
    >
      <q-icon v-if="icons" :name="PAGE_ICONS[page]" size="18px" aria-hidden="true" />
      {{ $t(`pages.${page}`) }}
    </RouterLink>
  </nav>
</template>

<script setup lang="ts">
import type { Page, PresetId } from '@tdl/domain';
import { PAGE_ICONS, presetPath } from '@/shell/navigation.ts';

// The page switcher in the header, where there is room for joined buttons: List, Calendar, Tree
// and Graph over the same preset.
defineProps<{
  preset: PresetId;
  current: Page;
  pages: readonly Page[];
  /** Whether each shows its icon, which takes more room. */
  icons: boolean;
}>();
const emit = defineEmits<{ switch: [page: Page] }>();
</script>

<style scoped>
.pages {
  display: inline-flex;
  border: 1px solid #808080;
  border-radius: 16px;
}

.page {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 0 12px;
  color: inherit;
  text-decoration: none;
  white-space: nowrap;
}

.page + .page {
  border-left: 1px solid rgba(128, 128, 128, 0.45);
}

.page:first-child {
  border-radius: 15px 0 0 15px;
}

.page:last-child {
  border-radius: 0 15px 15px 0;
}

.page:only-child {
  border-radius: 15px;
}

.page:hover {
  background: rgba(128, 128, 128, 0.2);
}

/* Heavier too, so it isn't told by colour alone. */
.page.chosen {
  background: rgba(10, 132, 255, 0.33);
  font-weight: 700;
}

.page:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>
