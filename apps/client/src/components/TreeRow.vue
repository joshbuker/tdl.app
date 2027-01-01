<template>
  <div
    ref="root"
    v-touch-hold="onHold(view.key)"
    class="tree-row col row no-wrap items-center"
    :class="{ phone, 'holdable-row': phone, 'q-item--dark': $q.dark.isActive }"
    :data-key="view.key"
    :data-task-id="task.id"
    @contextmenu="onContextMenu($event, view.key)"
  >
    <!-- A control's click goes no further: one that reaches the row folds or unfolds it. -->
    <q-checkbox
      v-if="editable"
      dense
      class="circle justify-center"
      :class="circle"
      checked-icon="check_circle"
      :unchecked-icon="CIRCLES[circle]"
      :model-value="task.completed"
      :aria-label="$t('list.complete', { title: task.title })"
      :tabindex="tabindex"
      :data-circle="circle"
      data-control="check"
      @click.stop
      @update:model-value="(done: boolean) => emit('complete', done)"
    />
    <!-- The same circle where the user may only view the task. The row's name says what it means. -->
    <span v-else class="circle row flex-center" :class="circle" :data-circle="circle">
      <q-icon :name="CIRCLES[circle]" size="20px" aria-hidden="true" />
    </span>
    <div class="lines">
      <div class="line row no-wrap items-center">
        <!-- Not draggable, as a long press would drag it on Android. -->
        <router-link
          :to="to"
          class="task-title"
          draggable="false"
          :class="{ 'text-strike': task.completed, 'outside muted': view.dimmed }"
          :tabindex="tabindex"
          data-control="title"
          @click.stop
        >
          {{ task.title }}
          <q-tooltip v-if="view.dimmed && !phone">{{ $t('tree.outsideTip') }}</q-tooltip>
        </router-link>
        <span v-if="view.row.inside > 0" class="count muted">
          {{ $t(`tree.${direction}`, { count: view.row.inside }) }}
        </span>
        <TaskBadges :open-prerequisites="view.row.openPrerequisites" :in-loop="view.inLoop" />
        <template v-if="!phone">
          <q-item-label caption class="dates">
            <RowDates :task="task" :options="dateOptions" />
          </q-item-label>
          <IdealAfterHint v-if="task.idealAfter !== null" :hint="task.idealAfter" />
        </template>
        <ListChip v-if="task.list !== null" :list="task.list" />
        <TaskPlaces
          v-if="places.length > 0 && !phone"
          :title="task.title"
          :places="places"
          :phone="phone"
          :tabindex="tabindex"
        />
      </div>
      <!-- Phones: what else there is goes on a second line. -->
      <div v-if="phone && hasDetails" class="line row no-wrap items-center">
        <q-item-label caption class="dates">
          <RowDates :task="task" :options="dateOptions" />
        </q-item-label>
        <IdealAfterHint v-if="task.idealAfter !== null" :hint="task.idealAfter" />
        <TaskPlaces
          v-if="places.length > 0"
          :title="task.title"
          :places="places"
          :phone="phone"
          :tabindex="tabindex"
        />
      </div>
    </div>
    <TaskRowMenu
      :ref="menuRef(view.key)"
      class="menu"
      :task-id="task.id"
      :title="task.title"
      :to="to"
      :tabindex="tabindex"
      @click.stop
      @leaving="emit('leaving')"
      @settled="emit('settled')"
    />
  </div>
</template>

<script setup lang="ts">
import type { TreeDirection } from '@tdl/domain';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RouteLocationRaw } from 'vue-router';
import IdealAfterHint from '@/components/IdealAfterHint.vue';
import ListChip from '@/components/ListChip.vue';
import RowDates from '@/components/RowDates.vue';
import TaskBadges from '@/components/TaskBadges.vue';
import TaskPlaces from '@/components/TaskPlaces.vue';
import TaskRowMenu from '@/components/TaskRowMenu.vue';
import { useRowMenus } from '@/composables/useRowMenus.ts';
import type { DateTextOptions } from '@/display/date-text.ts';
import { rowPlaces, treeRowName, type TreeRowView } from '@/display/tree-display.ts';

// What is in a row of the tree, after the arrow that Quasar's tree draws. Its controls have names
// of their own in `data-control`, and the row its key in `data-key`, for giving focus back to the
// same one when the row is drawn again.
const props = defineProps<{
  view: TreeRowView;
  direction: TreeDirection;
  dateOptions: DateTextOptions;
  /** The task's own address: its dialog over this page. */
  to: RouteLocationRaw;
  /** The user may complete the task. */
  editable: boolean;
  /** The row holds the tree's one Tab stop, so Tab goes on to its controls. */
  current: boolean;
}>();
const emit = defineEmits<{
  /** Its checkbox was ticked or unticked. */
  complete: [done: boolean];
  /** What was chosen in its menu may take it away. */
  leaving: [];
  /** That is done, or was refused, and the page shows it. */
  settled: [];
  /** The row with this key is on the page. */
  drawn: [key: string];
  /** It is about to go off it. */
  gone: [key: string];
}>();

/** A solid circle for what can be done now and a dashed one for what waits, so they differ in more than colour. */
const CIRCLES = {
  'next-up': 'radio_button_unchecked',
  waiting:
    'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0 -18@@fill:none;stroke:currentColor;stroke-width:2;stroke-dasharray:4.2 2.87|0 0 24 24',
  completed: 'check_circle',
};

const { t } = useI18n();
const { phone, menuRef, onHold, onContextMenu } = useRowMenus();
const task = computed(() => props.view.task);
const tabindex = computed(() => (props.current ? 0 : -1));
const places = computed(() => rowPlaces(props.view));
const circle = computed((): keyof typeof CIRCLES => {
  if (task.value.completed) return 'completed';
  return task.value.nextUp ? 'next-up' : 'waiting';
});
const hasDetails = computed(() => {
  const { schedule, deadline, idealAfter } = task.value;
  return schedule !== null || deadline !== null || idealAfter !== null || places.value.length > 0;
});

// Quasar draws the element that is the row to a screen reader, and has no way to name it.
const root = ref<HTMLElement | null>(null);
const name = computed(() => treeRowName(props.view, props.direction, props.dateOptions, t));
function setName(): void {
  root.value?.closest('[role="treeitem"]')?.setAttribute('aria-label', name.value);
}
watch(name, setName, { flush: 'post' });

onMounted(() => {
  setName();
  emit('drawn', props.view.key);
});
onBeforeUnmount(() => {
  emit('gone', props.view.key);
});
</script>

<style scoped>
.tree-row {
  min-height: 30px;
  gap: 8px;
  white-space: nowrap;
}

.tree-row.phone {
  min-height: 44px;
  gap: 0;
}

/* As big as a finger on phones. */
.circle {
  flex: none;
  min-width: 24px;
  min-height: 24px;
}

.phone .circle {
  min-width: 44px;
  min-height: 44px;
}

/* Each 3:1 or more on the page. Quasar colours the checkbox from inside. */
.circle.next-up,
.circle.next-up :deep(.q-checkbox__inner) {
  color: #2e7d32;
}

.circle.waiting,
.circle.waiting :deep(.q-checkbox__inner) {
  color: #757575;
}

.circle.completed {
  color: var(--q-primary);
}

.body--dark .circle.next-up,
.body--dark .circle.next-up :deep(.q-checkbox__inner) {
  color: #5fcf8f;
}

.body--dark .circle.waiting,
.body--dark .circle.waiting :deep(.q-checkbox__inner) {
  color: #9e9e9e;
}

/* Everything in a row is as wide as it is: the tree scrolls sideways rather than cut a title off. */
.lines,
.lines :deep(*) {
  flex-shrink: 0;
}

.line {
  gap: 8px;
  font-size: 0.875rem;
}

.line + .line {
  gap: 10px;
  font-size: 0.75rem;
}

/* Small and grey as List's, by the same Quasar caption. In the dark theme the row's `q-item--dark`
   lightens it: a caption has no `dark` prop, and the row is no QItem or QList, which would set the
   class. They stay parts of the line. */
.dates {
  display: contents;
}

/* For fingers, the title has all of its line's height: the row's, or what a second line leaves. */
.phone .line {
  min-height: 31px;
}

.phone .line:only-child {
  min-height: 44px;
}

.phone .line + .line {
  min-height: 22px;
}

/* Plain text in the theme's colour; still a link, which opens the task's dialog. */
.task-title {
  padding: 3px 0;
  text-decoration: none;
}

.phone .task-title {
  display: flex;
  align-items: center;
  align-self: stretch;
}

.task-title:not(.muted) {
  color: inherit;
}

.task-title:hover {
  text-decoration: underline;
}

.task-title.text-strike {
  text-decoration: line-through;
}

.task-title.outside {
  font-style: italic;
}

.count {
  border: 1px solid currentColor;
  border-radius: 8px;
  padding: 0 6px;
  font-size: 0.6875rem;
  line-height: 1.5;
}

.menu {
  margin-left: auto;
}

/* Small enough for a row, and still 24 px and more. */
.menu :deep(.q-btn) {
  font-size: 0.6875rem;
}
</style>
