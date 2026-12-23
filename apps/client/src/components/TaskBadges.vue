<template>
  <!-- The wireframes' small tags beside a task's title in task detail. -->
  <q-badge v-if="nextUp" color="blue-10" text-color="blue-1" :label="$t('task.nextUp')" />
  <q-badge
    v-if="openPrerequisites > 0"
    color="brown-9"
    text-color="amber-2"
    :label="$t('task.openPrerequisites', { count: openPrerequisites }, openPrerequisites)"
  />
  <q-badge v-if="inLoop" color="negative" :label="$t('task.inLoop')" />
  <q-badge v-if="redundant" color="warning" text-color="dark" :label="$t('task.redundant')" />
</template>

<script setup lang="ts">
/** A task's state as badges: next up, blocked by open prerequisites, in a loop, redundant link. */
withDefaults(
  defineProps<{
    nextUp?: boolean;
    openPrerequisites?: number;
    inLoop?: boolean;
    redundant?: boolean;
  }>(),
  { nextUp: false, openPrerequisites: 0, inLoop: false, redundant: false },
);
</script>
