<template>
  <div ref="root" :style="{ '--above': `${header}px`, '--below': `${footer}px` }">
    <div v-if="error !== null" role="alert" class="text-negative q-px-md q-pt-md">
      {{ $t(error) }}
    </div>
    <PageHint
      v-if="view.nothingNested"
      page="tree"
      :text="$t('tree.nothingNested')"
      @dismissed="focusCurrent"
    />
    <div role="status">
      <div v-if="view.limited" class="q-px-md q-pt-md">{{ $t('tree.limited') }}</div>
    </div>
    <div class="wide" @focusin="onFocusIn" @keydown.enter.capture="onEnter">
      <q-tree
        class="tree"
        dense
        no-transition
        node-key="key"
        :nodes="view.nodes"
        :expanded="view.expanded"
        virtual-scroll
        virtual-scroll-target="body"
        :virtual-scroll-item-size="phone ? 44 : 30"
        :virtual-scroll-sticky-size-start="header"
        :virtual-scroll-sticky-size-end="footer"
        @update:expanded="onPressed"
      >
        <template #default-header="{ key }">
          <TreeRow
            v-for="row in rowsAt(key)"
            :key="row.key"
            :view="row"
            :direction="direction"
            :date-options="dateOptions"
            :to="taskLink(row.task.id)"
            :editable="canEdit(row.task.id)"
            :current="row.key === current"
            @complete="(done) => setCompleted(row.task.id, done)"
          />
        </template>
      </q-tree>
    </div>
  </div>
  <CompleteBlockedDialog
    v-model="warningOpen"
    :warning="warning"
    :error="warningError"
    :choosing="choosing"
    @choose="choose"
  />
</template>

<script setup lang="ts">
import type { Id, TreeDirection } from '@tdl/domain';
import { useQuasar } from 'quasar';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import CompleteBlockedDialog from '@/components/CompleteBlockedDialog.vue';
import PageHint from '@/components/PageHint.vue';
import TreeRow from '@/components/TreeRow.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import { useCompleteTask } from '@/composables/useCompleteTask.ts';
import { useLayoutBars } from '@/composables/useLayoutBars.ts';
import { useTaskLink } from '@/composables/useTaskLink.ts';
import { hour12Of, type DateTextOptions } from '@/display/date-text.ts';
import { canEditTask } from '@/display/sharing-display.ts';
import { pressedBranch, type TreePageView, type TreeRowView } from '@/display/tree-display.ts';

// A preset's tasks as a tree (Tree view spec), in Quasar's tree, which draws only the rows near the
// screen. It is given the open rows, and says which was pressed; what is open comes from the view.
const props = defineProps<{
  view: TreePageView;
  direction: TreeDirection;
  today: Temporal.PlainDate;
}>();
const { state, controller } = useApp();
const device = useDevice();
const settings = useSettings();
const { locale, t } = useI18n();
const router = useRouter();
const $q = useQuasar();
const phone = computed(() => $q.screen.lt.sm);
const { header, footer } = useLayoutBars();

const root = ref<HTMLElement | null>(null);

/** The row Quasar asks for: none for a moment, when it goes. */
function rowsAt(key: string): TreeRowView[] {
  const row = props.view.rows.get(key);
  return row === undefined ? [] : [row];
}

/** How the rows' dates read, in the account's zone. */
const dateOptions = computed((): DateTextOptions => ({
  locale: locale.value,
  timeZone: settings.value.timeZone,
  hour12: hour12Of(settings.value.timeFormat),
  today: props.today,
}));

function canEdit(taskId: Id): boolean {
  if (state.value.kind !== 'ready' || device.value === null) return false;
  return canEditTask(device.value, state.value.me.userId, taskId);
}

/** A row's link: the task's dialog over this page. */
const taskLink = useTaskLink();

const error = ref<string | null>(null);
const { setCompleted, warning, warningOpen, warningError, choosing, choose } =
  useCompleteTask(error);

/** A row was pressed: `expanded` is what would be open then. */
function onPressed(expanded: readonly string[]): void {
  const change = pressedBranch(props.view, expanded, settings.value.expandEverywhere);
  // It shows at once; a failure to store it is the app core's to report.
  if (change !== null) void controller.changeOpenPlaces(props.direction, change);
}

// The tree is one Tab stop: the row that had focus last, or else the first. Only that row's controls
// can be reached by Tab.
const current = ref<string | null>(null);

/** The row an element is in, as Quasar draws it, and its key. */
function rowOf(element: EventTarget | null): { item: HTMLElement; key: string } | null {
  const item = (element as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
  const key = item?.querySelector<HTMLElement>('[data-key]')?.dataset.key;
  return item === null || key === undefined ? null : { item, key };
}

function onFocusIn({ target }: FocusEvent): void {
  const row = rowOf(target);
  if (row === null) return;
  current.value = row.key;
  // Pressing a control moves Quasar's Tab stop to its row too, which only focus on the row does.
  if (target !== row.item && row.item.tabIndex !== 0) {
    row.item.focus({ preventScroll: true });
    (target as HTMLElement).focus({ preventScroll: true });
  }
}

/** Enter opens the task of the row with focus, where Quasar would fold it. In a row, it is the control's. */
function onEnter(event: KeyboardEvent): void {
  const row = rowOf(event.target);
  if (row === null || row.item !== event.target) return;
  event.preventDefault();
  event.stopPropagation();
  const taskId = props.view.rows.get(row.key)?.task.id;
  if (taskId !== undefined) void router.push(taskLink(taskId));
}

/** Focuses the row that is the tree's Tab stop. */
function focusCurrent(): void {
  root.value?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
}
defineExpose({ focusCurrent });

// Quasar has no way to name the tree itself, which can have focus too: it's named as the page is.
const name = computed(() =>
  props.view.titleKey === null ? (props.view.title ?? '') : t(props.view.titleKey),
);
function setName(): void {
  root.value?.querySelector('[role="tree"]')?.setAttribute('aria-label', name.value);
}
onMounted(setName);
watch(name, setName, { flush: 'post' });
</script>

<style scoped>
/* The tree scrolls sideways in here, not the page. The browser mustn't move the page as rows come and go. */
.wide {
  overflow-x: auto;
  overflow-anchor: none;
  padding: 6px 12px;
}

.tree {
  width: max-content;
  min-width: 100%;
  color: #757575;
}

/* As wide as what is in it, or Quasar cuts titles off. Moved to by keyboard, a row comes out from
   under the header and the tab bar. */
.tree :deep(.q-tree__node-header) {
  flex: 1 0 auto;
  min-width: max-content;
  padding-top: 0;
  padding-bottom: 0;
  scroll-margin: var(--above) 0 calc(var(--below) + 8px);
}

@media (max-width: 599.98px) {
  .wide {
    padding-inline: 6px;
  }
}
</style>
