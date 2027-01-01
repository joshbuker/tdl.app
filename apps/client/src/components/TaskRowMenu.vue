<template>
  <div>
    <q-btn
      v-if="!phone"
      ref="button"
      flat
      round
      dense
      icon="more_vert"
      :aria-label="$t('list.moreFor', { title })"
      aria-haspopup="menu"
      :aria-expanded="shown ? 'true' : 'false'"
      :tabindex="tabindex"
      data-control="menu"
      @click="toggle"
    />
    <!-- Made when first opened: all of it for each row would slow a long list. -->
    <TaskRowMenuPopup
      v-if="opened"
      v-model="shown"
      :phone="phone"
      :target="target"
      :task-id="taskId"
      :title="title"
      :to="to"
      @leaving="emit('leaving')"
      @settled="emit('settled')"
    />
  </div>
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import { useQuasar, type QBtn } from 'quasar';
import { computed, ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import TaskRowMenuPopup from '@/components/TaskRowMenuPopup.vue';

// The menu of a task's row (List view spec): a ⋮ with a menu, and on phones, where the row opens it
// (`open`), a sheet named after the task, with nothing in the row. `to` is the task's own address.
// Every row has one of these, so what the menu needs to work is the popup's. `tabindex` is the ⋮'s:
// in the tree, only one row's controls are Tab stops.
defineProps<{ taskId: Id; title: string; to: RouteLocationRaw; tabindex?: number }>();
const emit = defineEmits<{
  /** What was chosen may take the row away, and the focus in it. */
  leaving: [];
  /** What was chosen is done, or was refused, and the page shows it. */
  settled: [];
}>();

const $q = useQuasar();
const phone = computed(() => $q.screen.lt.sm);

const shown = ref(false);
const opened = ref(false);
const button = ref<QBtn | null>(null);
const target = ref<HTMLElement | undefined>(undefined);

/** Opens it, if it isn't open yet. `returnTo` gets focus back when it closes: by default, what has it. */
function open(returnTo?: HTMLElement): void {
  if (shown.value) return;
  target.value = button.value?.$el as HTMLElement | undefined;
  // Quasar gives focus back to what had it as the menu opened.
  returnTo?.focus({ preventScroll: true });
  opened.value = true;
  shown.value = true;
}
defineExpose({ open });

/** The ⋮ was pressed. */
function toggle(): void {
  if (shown.value) {
    shown.value = false;
    return;
  }
  // Safari gives a button no focus when it's pressed.
  open(button.value?.$el as HTMLElement | undefined);
}
</script>
