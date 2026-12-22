<template>
  <div v-if="error !== null" role="alert" class="text-negative">{{ $t(error) }}</div>
  <q-list separator>
    <q-item v-for="task in rows" :key="task.id">
      <q-item-section v-if="editable.has(task.id)" side>
        <q-checkbox
          :model-value="task.completed"
          :aria-label="$t('list.complete', { title: task.title })"
          @update:model-value="(done: boolean) => setCompleted(task.id, done)"
        />
      </q-item-section>
      <q-item-section>
        <q-item-label>
          <router-link
            :to="`/tasks/${task.id}`"
            :class="task.completed ? 'text-strike text-grey' : undefined"
          >
            {{ task.title }}
          </router-link>
        </q-item-label>
      </q-item-section>
      <q-item-section v-if="task.list !== null || task.nextUp" side>
        <div class="row items-center no-wrap">
          <!-- One icon for every list until lists get their own in plan 1b. -->
          <q-chip v-if="task.list !== null" dense icon="list" :label="task.list.title" />
          <q-badge v-if="task.nextUp" color="positive" :label="$t('list.nextUp')" />
        </div>
      </q-item-section>
    </q-item>
  </q-list>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { canEditTask } from '@/display/sharing-display.ts';
import type { TaskRow } from '@/display/task-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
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

async function setCompleted(taskId: string, done: boolean): Promise<void> {
  if (state.value.kind !== 'ready') return;
  const completedAt = done ? new Date().toISOString() : null;
  const result = await state.value.replica.setTaskField(taskId, 'completedAt', completedAt);
  error.value = result.ok ? null : errorKey(result.errors[0]?.code ?? 'unknown');
  if (result.ok) playCompletionSound(done, controller.settings());
}
</script>
