<template>
  <div class="change">
    <div v-if="empty" class="caption">{{ $t('activity.noText') }}</div>
    <div v-else-if="diff?.kind === 'words'" class="text">
      <template v-for="(part, i) in diff.parts" :key="i">
        <template v-if="part.kind === 'same'">{{ part.text }}</template>
        <component :is="part.kind === 'added' ? 'ins' : 'del'" v-else :class="part.kind"
          ><span class="visually-hidden">{{ `${$t(`activity.${part.kind}`)} ` }}</span
          >{{ visibleText(part) }}</component
        >
      </template>
    </div>
    <!-- Not compared: the old text isn't known, or comparing took too long. -->
    <template v-else>
      <template v-if="notes.before !== null">
        <div class="caption">{{ $t('activity.before') }}</div>
        <div class="text">{{ notes.before }}</div>
      </template>
      <div v-else class="caption">{{ $t('activity.beforeUnknown') }}</div>
      <div class="caption">{{ $t('activity.after') }}</div>
      <div v-if="notes.after === ''" class="caption">{{ $t('activity.noText') }}</div>
      <div v-else class="text">{{ notes.after }}</div>
    </template>
    <q-btn
      v-if="copy !== null"
      flat
      dense
      no-caps
      color="primary"
      class="copy"
      :label="$t(copy.labelKey)"
      @click="copyText(copy.text, $t('activity.copied'))"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useCopy } from '@/composables/useCopy.ts';
import type { ActivityEntry } from '@/display/activity/entries.ts';
import { notesCopy, notesDiff, visibleText } from '@/display/notes-diff.ts';

/**
 * What an opened notes entry shows: what was added and removed, and a button to copy the old text,
 * or the version that lost. It is made when the entry opens, so texts are compared only then, and
 * again only if the user types on in that session.
 */
const props = defineProps<{ notes: NonNullable<ActivityEntry['notes']> }>();
const copyText = useCopy();

// The texts on their own: the entry is a new object at every change on the device.
const before = computed(() => props.notes.before);
const after = computed(() => props.notes.after);
const diff = computed(() => (before.value === null ? null : notesDiff(before.value, after.value)));
/** There were no notes before, and none after. */
const empty = computed(() => before.value === '' && after.value === '');
const copy = computed(() => notesCopy(props.notes));
</script>

<style scoped>
.change {
  margin: 6px 0 2px;
  padding: 8px 10px;
  border: 1px solid var(--activity-box-border);
  border-radius: 6px;
  background: var(--activity-box);
  font-size: 0.8125rem;
}

/* The text as it was written, spaces and line breaks too. */
.text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.caption {
  color: var(--activity-dim);
  font-size: 0.75rem;
}

.text + .caption {
  margin-top: 8px;
}

/* Underlined and struck through, so the colour isn't all that tells them apart. */
.added {
  background: var(--activity-added);
  color: var(--activity-added-text);
  text-decoration: underline;
}

.removed {
  background: var(--activity-removed);
  color: var(--activity-removed-text);
  text-decoration: line-through;
}

/* A phrase and what replaced it. */
.removed + .added {
  margin-left: 3px;
}

.copy {
  margin: 4px 0 0 -4px;
  font-size: 0.8125rem;
}
</style>
