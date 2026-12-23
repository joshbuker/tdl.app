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
        size="sm"
        color="primary"
        icon="add"
        :label="addLabel"
        @click="emit('add')"
      />
    </div>
    <q-list v-if="links.length > 0" dense>
      <q-item v-for="link in links" :key="link.linkId" class="q-px-none">
        <q-item-section side>
          <span role="img" :aria-label="link.done ? $t('task.done') : $t('task.notDone')">
            <q-icon
              :name="link.done ? 'check_circle' : 'radio_button_unchecked'"
              :color="link.done ? 'grey' : undefined"
              size="20px"
            />
          </span>
        </q-item-section>
        <q-item-section>
          <q-item-label>
            <!-- Opens the linked task in place (Edit a task spec). -->
            <router-link
              :to="linkTo(link.taskId)"
              class="linked-title"
              :class="{ 'text-strike text-grey': link.done }"
              >{{ link.title }}</router-link
            >
          </q-item-label>
        </q-item-section>
        <q-item-section v-if="link.inLoop" side>
          <q-badge color="negative" :label="$t('task.inLoop')" />
        </q-item-section>
        <q-item-section v-if="link.redundant" side>
          <q-badge color="warning" text-color="dark" :label="$t('task.redundant')" />
        </q-item-section>
        <q-item-section v-if="editable" side>
          <q-btn
            flat
            round
            dense
            icon="close"
            :aria-label="$t('task.removeLink', { title: link.title })"
            @click="emit('remove', link.linkId)"
          />
        </q-item-section>
      </q-item>
    </q-list>
  </section>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router';
import type { LinkedTask } from '@/display/task-detail-display.ts';

/**
 * A task's prerequisites or postrequisites in task detail. `editable`: the user may change the
 * task's links, so there is "+ Add" and each link has a remove button. `linkTo` is where choosing
 * a linked task goes.
 */
defineProps<{
  heading: string;
  addLabel: string;
  links: LinkedTask[];
  editable: boolean;
  linkTo: (taskId: string) => RouteLocationRaw;
}>();
const emit = defineEmits<{ remove: [linkId: string]; add: [] }>();
</script>

<style scoped>
.linked-title {
  color: inherit;
  text-decoration: none;
}

.linked-title:hover {
  text-decoration: underline;
}

.linked-title.text-strike {
  text-decoration: line-through;
}
</style>
