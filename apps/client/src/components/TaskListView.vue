<template>
  <div v-if="error !== null" role="alert" class="text-negative">{{ $t(error) }}</div>
  <q-list separator>
    <q-item v-for="task in rows" :key="task.id" dense>
      <q-item-section v-if="editable.has(task.id)" side>
        <!-- Round, as in the wireframes. -->
        <q-checkbox
          checked-icon="check_circle"
          unchecked-icon="radio_button_unchecked"
          :model-value="task.completed"
          :aria-label="$t('list.complete', { title: task.title })"
          @update:model-value="(done: boolean) => setCompleted(task, done)"
        />
      </q-item-section>
      <q-item-section>
        <q-item-label class="row items-center no-wrap q-gutter-x-sm">
          <!-- Plain text in the theme's colour; still a link, which opens the task's dialog. -->
          <router-link
            :to="taskLink(task.id)"
            class="task-title ellipsis"
            :class="{ 'text-strike': task.completed }"
          >
            {{ task.title }}
          </router-link>
          <q-badge v-if="task.nextUp" outline color="primary" :label="$t('list.nextUp')" />
        </q-item-label>
      </q-item-section>
      <q-item-section v-if="task.list !== null" side>
        <!-- The list's chip: its icon and title on its colour. -->
        <span
          class="list-chip row items-center no-wrap"
          :style="{ background: task.list.color, color: task.list.textColor }"
        >
          <q-icon :name="task.list.icon" size="14px" class="q-mr-xs" /><span class="ellipsis">{{
            task.list.title
          }}</span>
        </span>
      </q-item-section>
    </q-item>
  </q-list>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, type RouteLocationRaw } from 'vue-router';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { canEditTask } from '@/display/sharing-display.ts';
import type { TaskRow } from '@/display/task-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { openedState, withDialog } from '@/shell/dialogs.ts';
import { notices } from '@/shell/notices.ts';
import { playCompletionSound } from '@/shell/sounds.ts';

// A page's tasks as a list: a checkbox for those the user may edit, a link to each, its list when
// the tasks span several, and whether it is next up.
const props = defineProps<{ rows: TaskRow[] }>();
const { state, controller } = useApp();
const device = useDevice();

const editable = computed(() => {
  const current = device.value;
  if (state.value.kind !== 'ready' || current === null) return new Set<string>();
  const { userId } = state.value.me;
  return new Set(
    props.rows.filter((task) => canEditTask(current, userId, task.id)).map((t) => t.id),
  );
});

const error = ref<string | null>(null);

const route = useRoute();

/** A row's link: the task's dialog over this page. */
function taskLink(taskId: string): RouteLocationRaw {
  return { query: withDialog(route.query, { kind: 'task', taskId }), state: openedState() };
}

/** Completes or reopens a task, held with an Undo notice. */
async function setCompleted(task: TaskRow, done: boolean): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready') return;
  const completedAt = done ? new Date().toISOString() : null;
  const notice = done ? notices.completed(task.title) : notices.uncompleted(task.title);
  const result = await current.undo.edit(notice, (options) =>
    current.replica.setTaskField(task.id, 'completedAt', completedAt, options),
  );
  error.value = result.ok ? null : errorKey(result.errors[0]?.code ?? 'unknown');
  if (result.ok) playCompletionSound(done, controller.settings());
}
</script>

<style scoped>
.task-title {
  color: inherit;
  text-decoration: none;
}

.task-title:hover {
  text-decoration: underline;
}

.list-chip {
  max-width: 12rem;
  border-radius: 4px;
  padding: 0 6px;
  font-size: 12px;
  line-height: 20px;
}
</style>
