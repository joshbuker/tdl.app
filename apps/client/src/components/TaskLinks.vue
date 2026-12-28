<template>
  <section :aria-label="heading">
    <!-- A one-line heading with its "+ Add", even when empty, so the order never shifts. -->
    <div class="row items-center no-wrap">
      <h2 class="text-overline text-grey col q-my-none">{{ heading }}</h2>
      <q-btn
        v-if="canAdd"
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
        :link-to="linkTo"
        @set-kind="(kind) => emit('setKind', link.linkId, kind)"
        @edit-reason="emit('editReason', link)"
        @unlink="emit('unlink', link.linkId)"
      />
    </q-list>
  </section>
</template>

<script setup lang="ts">
import type { LinkKind } from '@tdl/domain';
import type { RouteLocationRaw } from 'vue-router';
import LinkedTaskRow from '@/components/LinkedTaskRow.vue';
import type { LinkedTask } from '@/display/task-detail-display.ts';

/**
 * A task's prerequisites or postrequisites in task detail. `canAdd`: the user may link the task
 * (it's editable and doesn't repeat), so there is "+ Add"; each link's ⋮ has Make preferred (or
 * required), Edit reason and Unlink when that link can be changed. `linkTo` is where choosing a
 * linked task goes.
 */
defineProps<{
  heading: string;
  addLabel: string;
  links: LinkedTask[];
  canAdd: boolean;
  linkTo: (taskId: string) => RouteLocationRaw;
}>();
const emit = defineEmits<{
  unlink: [linkId: string];
  setKind: [linkId: string, kind: LinkKind];
  editReason: [link: LinkedTask];
  add: [];
}>();
</script>
