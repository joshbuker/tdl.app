<template>
  <!-- The box takes focus when what had it has gone, and as the builder opens: Enter does nothing
  there. -->
  <div
    class="group"
    :class="{ nested: path !== '' }"
    role="group"
    tabindex="-1"
    :data-key="group.key"
    :data-autofocus="path === '' ? '' : undefined"
    :aria-label="
      path === '' ? $t('advancedFilter.showTasks') : $t('advancedFilter.group', { group: path })
    "
  >
    <div class="head row items-center no-wrap">
      <div class="col row items-center">
        <span v-if="path === '' && heading" class="heading text-weight-bold" aria-hidden="true">
          {{ $t('advancedFilter.showTasks') }}
        </span>
        <SegmentedChoice v-model="match" :label="$t('advancedFilter.match')" :options="matches" />
      </div>
      <q-btn
        v-if="removeLabel !== null"
        flat
        round
        dense
        size="sm"
        icon="close"
        class="remove"
        :aria-label="removeLabel"
        @click="emit('act', { kind: 'remove', key: group.key })"
      />
    </div>
    <template v-for="item in items" :key="item.key">
      <FilterGroupBox
        v-if="item.group !== null"
        :root="root"
        :group="item.group.draft"
        :path="item.group.path"
        :remove-label="text(item.removeLabel)"
        @act="(action) => emit('act', action)"
      />
      <FilterConditionRow
        v-if="item.condition !== null"
        :condition="item.condition"
        :name="text(item.name)"
        :remove-label="text(item.removeLabel)"
        @act="(action) => emit('act', action)"
      />
    </template>
    <div class="row add">
      <q-btn
        v-if="offers.condition"
        v-bind="ADD"
        :label="$t('advancedFilter.addCondition')"
        :aria-label="$t('advancedFilter.addConditionLabel')"
        @click="emit('act', { kind: 'addCondition', group: group.key })"
      />
      <q-btn
        v-if="offers.group"
        v-bind="ADD"
        :label="$t('advancedFilter.addGroup')"
        :aria-label="$t('advancedFilter.addGroupLabel')"
        @click="emit('act', { kind: 'addGroup', group: group.key })"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import FilterConditionRow from '@/components/filter/FilterConditionRow.vue';
import SegmentedChoice from '@/components/SegmentedChoice.vue';
import { groupItems } from '@/display/advanced-filter-display.ts';
import type { FilterText } from '@/display/filter-display.ts';
import { offersMore, type BuilderAction, type DraftGroup } from '@/forms/filter-builder.ts';

// A group of conditions, and the groups inside it, to any depth.
const props = withDefaults(
  defineProps<{
    /** The outermost group, which says how much more there may be. */
    root: DraftGroup;
    group: DraftGroup;
    /** Its place among the groups ("1.2"); empty for the outermost. */
    path: string;
    heading?: boolean;
    /** Null for the outermost, which can't be removed. */
    removeLabel?: string | null;
  }>(),
  { heading: false, removeLabel: null },
);
const emit = defineEmits<{ act: [action: BuilderAction] }>();

const ADD = { flat: true, dense: true, noCaps: true, color: 'primary', icon: 'add' };

const { t } = useI18n();
const items = computed(() => groupItems(props.group, props.path));
const offers = computed(() => offersMore(props.root, props.group.key));

function text({ key, params = {} }: FilterText): string {
  return t(key, params);
}

const match = computed({
  get: () => props.group.match,
  set: (value) => emit('act', { kind: 'match', group: props.group.key, match: value }),
});
const matches = computed(() => [
  { value: 'all' as const, label: t('advancedFilter.matchAll') },
  { value: 'any' as const, label: t('advancedFilter.matchAny') },
]);
</script>

<style scoped>
.group {
  border-radius: 8px;
}

.group:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 1px;
}

/* A shade over the box it is in, as deep as they go. */
.nested {
  margin: 8px 0 8px 14px;
  padding: 10px;
  border: 1px solid rgba(128, 128, 128, 0.6);
  background: rgba(128, 128, 128, 0.1);
}

.head > .col {
  gap: 6px 12px;
}

.remove {
  flex: none;
  min-width: 28px;
  min-height: 28px;
}

.add {
  gap: 4px 12px;
}

.add :deep(.on-left) {
  margin-right: 4px;
  font-size: 18px;
}

@media (max-width: 599.98px) {
  .nested {
    margin-left: 0;
    padding: 8px;
  }
}
</style>
