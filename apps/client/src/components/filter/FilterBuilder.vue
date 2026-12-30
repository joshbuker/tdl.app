<template>
  <!-- What is being built is the model, which whoever shows this stores. Focus stays in it as items
  come and go. -->
  <div ref="root" class="filter-builder" @focusin="onFocus">
    <FilterGroupBox :root="draft" :group="draft" :path="''" :heading="heading" @act="onAct" />
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, shallowRef, watch } from 'vue';
import FilterGroupBox from '@/components/filter/FilterGroupBox.vue';
import { act, survivorOf, type BuilderAction, type DraftGroup } from '@/forms/filter-builder.ts';

// The advanced filter's builder (Filtering and sorting): conditions, in groups that match all or
// any of what they hold. What a change does is in forms/filter-builder.ts, and what it all says in
// display/advanced-filter-display.ts.
const model = defineModel<DraftGroup>({ required: true });
withDefaults(
  defineProps<{
    /** Shows "Show tasks that match" before the outermost All or Any. */
    heading?: boolean;
  }>(),
  { heading: true },
);

/** The model with every change made here so far: two in one go must both count. */
const draft = shallowRef(model.value);
watch(
  model,
  (now) => {
    draft.value = now;
  },
  { flush: 'sync' },
);

const root = ref<HTMLElement | null>(null);

/** Focuses an item's box, where Enter does nothing, or a new condition's field. */
function focusItem(key: string, field = false): void {
  const box = root.value?.querySelector<HTMLElement>(`[data-key="${key}"]`);
  const found = field ? box?.querySelector<HTMLElement>('[data-field]') : box;
  found?.focus();
  found?.scrollIntoView({ block: 'nearest' });
}

async function onAct(action: BuilderAction): Promise<void> {
  const done = act(draft.value, action);
  draft.value = done.draft;
  model.value = done.draft;
  if (done.focus === null) return;
  await nextTick();
  focusItem(done.focus.key, done.focus.field);
}

/** The item focus was in last. */
let held: string | null = null;
function onFocus(event: FocusEvent): void {
  held = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset['key'] ?? null;
}

// Another device's change can take away what has focus: it goes to the nearest item left.
watch(draft, async (now, before) => {
  if (held === null) return;
  const next = survivorOf(before, now, held);
  await nextTick();
  if (document.activeElement === document.body) focusItem(next);
});
</script>
