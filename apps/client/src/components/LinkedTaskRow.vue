<template>
  <q-item class="q-px-none linked-task">
    <q-item-section side top class="q-pt-xs">
      <span role="img" :aria-label="link.done ? $t('task.done') : $t('task.notDone')">
        <q-icon
          :name="link.done ? 'check_circle' : 'radio_button_unchecked'"
          :color="link.done ? 'grey' : undefined"
          size="20px"
        />
      </span>
    </q-item-section>
    <q-item-section>
      <q-item-label class="row items-center q-gutter-x-xs">
        <!-- Opens the linked task in place (Edit a task spec). -->
        <router-link
          :to="linkTo(link.taskId)"
          class="linked-title"
          :class="{ 'text-strike muted': link.done }"
          >{{ link.title }}</router-link
        >
        <q-badge
          v-if="link.ignored"
          color="grey-9"
          text-color="grey-3"
          :label="$t('task.linkIgnored')"
        />
        <TaskBadges
          :next-up="link.nextUp"
          :open-prerequisites="link.openPrerequisites"
          :in-loop="link.inLoop"
          :redundant="link.redundant"
        />
        <!-- Only soft links are labelled: hard is the default. -->
        <q-badge
          v-if="link.kind === 'soft'"
          color="grey-9"
          text-color="grey-3"
          :label="$t('task.linkPreferred')"
        />
      </q-item-label>
      <q-item-label v-if="link.reason !== ''" caption>
        <NoteText :text="link.reason" inline />
      </q-item-label>
    </q-item-section>
    <q-item-section side top>
      <q-btn
        flat
        round
        dense
        icon="more_vert"
        :aria-label="$t('task.linkMenu', { title: link.title })"
        aria-haspopup="menu"
      >
        <q-menu @before-show="otherKind = link.kind === 'soft' ? 'hard' : 'soft'">
          <q-list dense style="min-width: 160px">
            <!-- Not marked as the open page, which it is but for the task in its address. -->
            <q-item
              v-close-popup
              clickable
              role="menuitem"
              :active="false"
              :to="linkTo(link.taskId)"
            >
              <q-item-section>{{ $t('task.open') }}</q-item-section>
            </q-item>
            <template v-if="link.editable">
              <q-item v-close-popup clickable role="menuitem" @click="emit('setKind', otherKind)">
                <q-item-section>{{
                  otherKind === 'soft' ? $t('task.makePreferred') : $t('task.makeRequired')
                }}</q-item-section>
              </q-item>
              <q-item v-close-popup clickable role="menuitem" @click="emit('editReason')">
                <q-item-section>{{ $t('task.editReason') }}</q-item-section>
              </q-item>
              <q-item v-close-popup clickable role="menuitem" @click="emit('unlink')">
                <q-item-section>{{ $t('task.unlink') }}</q-item-section>
              </q-item>
            </template>
          </q-list>
        </q-menu>
      </q-btn>
    </q-item-section>
  </q-item>
</template>

<script setup lang="ts">
import type { LinkKind } from '@tdl/domain';
import { ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import NoteText from '@/components/NoteText.vue';
import TaskBadges from '@/components/TaskBadges.vue';
import type { LinkedTask } from '@/display/task-detail-display.ts';

/**
 * One linked task in task detail: its title (choosing it opens it in place), its badges, its
 * reason beneath, and a ⋮ with Open, and when the user may change this link, Make preferred (or
 * required), Edit reason and Unlink.
 */
defineProps<{
  link: LinkedTask;
  linkTo: (taskId: string) => RouteLocationRaw;
}>();
const emit = defineEmits<{ setKind: [kind: LinkKind]; editReason: []; unlink: [] }>();

/** What the menu offers to make the link, set as it opens: it mustn't flip as the menu fades out. */
const otherKind = ref<LinkKind>('soft');
</script>

<style scoped>
.linked-title {
  text-decoration: none;
}

.linked-title:not(.muted) {
  color: inherit;
}

.linked-title:hover {
  text-decoration: underline;
}

.linked-title.text-strike {
  text-decoration: line-through;
}
</style>
