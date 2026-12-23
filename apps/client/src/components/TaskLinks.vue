<template>
  <section :aria-label="heading">
    <!-- A one-line heading with its "+ Add", even when empty, so the order never shifts. -->
    <div class="row items-center no-wrap">
      <h2 class="text-overline text-grey col q-my-none">{{ heading }}</h2>
      <q-btn
        v-if="editable"
        flat
        dense
        no-caps
        color="primary"
        icon="add"
        :label="addLabel"
        @click="emit('add')"
      />
    </div>
    <q-list v-if="links.length > 0" dense>
      <LinkedTaskRow
        v-for="link in links"
        :key="link.linkId"
        :link="link"
        :editable="editable"
        :link-to="linkTo"
        @edit-reason="emit('editReason', link)"
        @unlink="emit('unlink', link.linkId)"
      />
    </q-list>
  </section>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router';
import LinkedTaskRow from '@/components/LinkedTaskRow.vue';
import type { LinkedTask } from '@/display/task-detail-display.ts';

/**
 * A task's prerequisites or postrequisites in task detail. `editable`: the user may change the
 * task's links, so there is "+ Add" and each link's ⋮ has Edit reason and Unlink. `linkTo` is
 * where choosing a linked task goes.
 */
defineProps<{
  heading: string;
  addLabel: string;
  links: LinkedTask[];
  editable: boolean;
  linkTo: (taskId: string) => RouteLocationRaw;
}>();
const emit = defineEmits<{ unlink: [linkId: string]; editReason: [link: LinkedTask]; add: [] }>();
</script>
