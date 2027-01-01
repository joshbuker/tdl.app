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
    <div
      ref="frame"
      class="wide"
      @focusin="onFocusIn"
      @focusout="onFocusOut"
      @keydown.capture="onKeydown"
    >
      <q-tree
        ref="tree"
        class="tree"
        :style="{ minWidth }"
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
            @complete="(done) => complete(row, done)"
            @leaving="leave(row.key)"
            @settled="settle(row.key)"
            @drawn="drawn"
            @gone="gone"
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
    @hide="warningHidden"
  />
</template>

<script setup lang="ts">
import type { Id, TreeDirection } from '@tdl/domain';
import { useQuasar, type QTree } from 'quasar';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import CompleteBlockedDialog from '@/components/CompleteBlockedDialog.vue';
import PageHint from '@/components/PageHint.vue';
import TreeRow from '@/components/TreeRow.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import { useCompleteTask } from '@/composables/useCompleteTask.ts';
import { useDateOptions } from '@/composables/useDateOptions.ts';
import { useDrawnRows } from '@/composables/useDrawnRows.ts';
import { useLayoutBars } from '@/composables/useLayoutBars.ts';
import { taskDetailHidden } from '@/composables/useShellRequests.ts';
import { useTaskLink } from '@/composables/useTaskLink.ts';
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
const { t } = useI18n();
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
const dateOptions = useDateOptions(() => props.today);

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

// Which rows are drawn, and where focus and the page go as they change. The tree is one Tab stop: the
// row that had focus last, or else the first. Only that row's controls can be reached by Tab.
const frame = ref<HTMLElement | null>(null);
const tree = ref<QTree | null>(null);
const {
  current,
  minWidth,
  onFocusIn,
  onFocusOut,
  onKeydown: moveByKey,
  drawn,
  gone,
  leave,
  settle,
  giveBack,
  focusCurrent: focusLast,
} = useDrawnRows({
  view: () => props.view,
  direction: () => props.direction,
  frame,
  tree,
});

async function complete(row: TreeRowView, done: boolean): Promise<void> {
  leave(row.key);
  try {
    await setCompleted(row.task.id, done);
    await nextTick();
  } finally {
    // Otherwise the warning is asking about it, and it settles as that closes.
    if (!warningOpen.value) settle(row.key);
    else asking = row.key;
  }
}

/** The row that the warning asks about. */
let asking: string | null = null;

async function warningHidden(): Promise<void> {
  if (asking !== null) settle(asking);
  asking = null;
  // Once the dialog has gone, with any focus still in it: its row may have gone too.
  await nextTick();
  giveBack();
}

// A task's dialog gives focus back to what had it as it opened, which has gone if its row has another
// place since.
watch(taskDetailHidden, async () => {
  // Once the dialog has gone, as above.
  await nextTick();
  giveBack();
});

function onKeydown(event: KeyboardEvent): void {
  if (!moveByKey(event) && event.key === 'Enter') onEnter(event);
}

/**
 * Enter opens the task of the row with focus, where Quasar would fold it; with another key held it
 * does neither. In a row, it is the control's.
 */
function onEnter(event: KeyboardEvent): void {
  const item = event.target as HTMLElement;
  if (item.getAttribute('role') !== 'treeitem') return;
  event.stopPropagation();
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const key = item.querySelector<HTMLElement>('[data-key]')?.dataset['key'] ?? '';
  const taskId = props.view.rows.get(key)?.task.id;
  if (taskId !== undefined) void router.push(taskLink(taskId));
}

/** Focuses the row that had focus last, drawn or not, or else the first. */
function focusCurrent(): void {
  if (focusLast()) return;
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
