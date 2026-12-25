<template>
  <!-- The create dialog (Create a task spec), over whatever is showing. Wide screens: a dialog with
  the box, the list chip, the possible duplicates and the buttons. Phones: a sheet at the bottom,
  above the keyboard, with the duplicates floating above it. -->
  <q-dialog
    data-back-layer="create"
    :model-value="context !== null"
    :position="phone ? 'bottom' : 'standard'"
    no-route-dismiss
    :aria-label="linkedTo === null ? $t('create.dialog') : linkedTo.heading"
    @update:model-value="(value: boolean) => !value && close()"
    @show="focusTitle"
    @hide="onHidden"
  >
    <div class="create column no-wrap" :class="phone ? 'phone full-width' : 'wide'">
      <!-- The whole sheet, the matches above it included, so notices sit above both. -->
      <q-resize-observer v-if="phone" @resize="(size) => (sheetHeight = size.height)" />
      <q-card v-if="phone && duplicates.total > 0" flat bordered class="q-mb-sm">
        <CreateMatches :view="duplicates" :link="candidates" compact @choose="choose" />
      </q-card>

      <q-card class="create-card column no-wrap q-pa-sm q-gutter-y-sm">
        <!-- From task detail: one line says what the new task will be linked to. -->
        <div
          v-if="linkedTo !== null"
          class="linked-to text-grey-4 ellipsis"
          :class="phone ? 'text-caption' : 'text-subtitle2'"
        >
          {{ phone ? linkedTo.line : linkedTo.heading }}
        </div>
        <div v-if="converting !== null" class="linked-to text-grey-4 ellipsis text-caption">
          {{ converting }}
        </div>
        <!-- One box: the title, larger, its line, then the notes, smaller. -->
        <div>
          <q-input
            ref="titleInput"
            :model-value="entry.title"
            type="textarea"
            autogrow
            filled
            dense
            hide-bottom-space
            input-class="text-h6"
            :input-style="{ maxHeight: '6rem' }"
            :placeholder="$t('create.title')"
            :aria-label="$t('create.title')"
            :error="entry.error !== null"
            :error-message="entry.error === null ? undefined : $t(entry.error)"
            @update:model-value="(value) => entry.type(String(value ?? ''))"
            @keydown.enter="onTitleEnter"
          />
          <q-input
            ref="notesInput"
            v-model="entry.notes"
            type="textarea"
            autogrow
            filled
            dense
            hide-bottom-space
            input-class="text-body2"
            :placeholder="$t('create.notes')"
            :aria-label="$t('create.notes')"
          />
        </div>

        <!-- The chips: the list, the date and the deadline (and the prioritize date once set), with
        ⋯ for the rest. Phones: ⋯ on the left and ↑ on the right. -->
        <div v-if="phone || entry.title !== ''" class="row items-center no-wrap q-gutter-x-xs">
          <q-btn
            v-if="phone"
            ref="optionsButton"
            flat
            round
            dense
            icon="more_horiz"
            :aria-label="$t('create.options')"
            aria-haspopup="menu"
          >
            <q-menu>
              <q-list dense style="min-width: 200px">
                <q-item
                  clickable
                  role="menuitemcheckbox"
                  :aria-checked="String(keepOpen)"
                  @click="setKeepOpen(!keepOpen)"
                >
                  <q-item-section>{{ $t('create.keepOpen') }}</q-item-section>
                  <q-item-section side>
                    <q-icon :name="keepOpen ? 'check_box' : 'check_box_outline_blank'" />
                  </q-item-section>
                </q-item>
                <q-item
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="openPicker('prioritize', optionsAnchor)"
                >
                  <q-item-section>{{ $t('create.prioritize') }}</q-item-section>
                </q-item>
                <q-item
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="openPicker('schedule', optionsAnchor)"
                >
                  <q-item-section>{{ $t('create.duration') }}</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
          <div class="col row no-wrap q-gutter-x-xs scroll-x">
            <q-btn
              v-if="list !== null"
              outline
              rounded
              dense
              no-caps
              padding="2px 10px"
              :aria-label="`${$t('task.list')}: ${list.title}`"
              @click="phone && (picking = true)"
            >
              <q-icon :name="list.icon" :style="{ color: list.color }" size="18px" />
              <span class="q-ml-xs ellipsis">{{ list.title }}</span>
              <q-menu v-if="!phone">
                <q-list dense style="min-width: 200px" :aria-label="$t('create.pickList')">
                  <ListPickerItems :lists="lists" menu @pick="pickList" />
                </q-list>
              </q-menu>
            </q-btn>
            <q-btn
              v-for="chip in dateChipList"
              :key="chip.kind"
              outline
              rounded
              dense
              no-caps
              padding="2px 10px"
              :aria-label="chip.ariaLabel"
              @click="openPicker(chip.kind, $event.currentTarget as HTMLElement)"
            >
              <q-icon :name="chip.icon" size="18px" aria-hidden="true" />
              <span class="q-ml-xs ellipsis">{{ chip.label }}</span>
              <q-icon v-if="chip.repeats" name="repeat" size="16px" aria-hidden="true" />
            </q-btn>
          </div>
          <q-btn
            v-if="!phone"
            ref="optionsButton"
            flat
            round
            dense
            icon="more_horiz"
            :aria-label="$t('create.options')"
            aria-haspopup="menu"
          >
            <q-menu>
              <q-list dense style="min-width: 200px">
                <q-item
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="openPicker('prioritize', optionsAnchor)"
                >
                  <q-item-section>{{ $t('create.prioritize') }}</q-item-section>
                </q-item>
                <q-item
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="openPicker('schedule', optionsAnchor)"
                >
                  <q-item-section>{{ $t('create.duration') }}</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
          <q-btn
            v-if="phone"
            round
            unelevated
            dense
            icon="arrow_upward"
            :color="entry.title.trim() === '' ? 'grey-7' : 'secondary'"
            :aria-label="$t('create.save')"
            @click="submit"
          />
        </div>

        <template v-if="!phone">
          <CreateMatches
            v-if="duplicates.total > 0"
            :view="duplicates"
            :link="candidates"
            @choose="choose"
          />
          <div class="row items-center no-wrap q-gutter-x-sm">
            <q-checkbox
              dense
              :model-value="keepOpen"
              :label="$t('create.keepOpen')"
              class="text-grey-5"
              @update:model-value="setKeepOpen"
            />
            <q-space />
            <q-btn flat no-caps :label="$t('create.cancel')" @click="close" />
            <q-btn
              unelevated
              no-caps
              color="secondary"
              :label="linkedTo === null ? $t('create.add') : $t('create.addAsNew')"
              @click="submit"
            />
          </div>
        </template>
        <div v-if="settingError !== null" role="alert" class="text-negative text-caption">
          {{ $t(settingError) }}
        </div>
      </q-card>
    </div>

    <DatePicker
      ref="picker"
      :kind="pickerKind"
      :model-value="dateValues[pickerKind]"
      :other-dates="otherDatesOf(dateValues, pickerKind)"
      :repeat="pickerKind === 'schedule' ? (repeat?.rule ?? null) : null"
      @pick="pick"
    />

    <!-- Phones: the list picker in a sheet from the bottom. -->
    <q-dialog v-model="picking" position="bottom" :aria-label="$t('create.pickList')">
      <q-card class="full-width">
        <q-card-section class="text-subtitle1">{{ $t('create.pickList') }}</q-card-section>
        <q-list>
          <ListPickerItems :lists="lists" @pick="pickList" />
        </q-list>
      </q-card>
    </q-dialog>
  </q-dialog>
</template>

<script setup lang="ts">
import type { Id, LinkRejection, Person, Recurrence } from '@tdl/domain';
import { useQuasar, type QBtn, type QInput } from 'quasar';
import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import CreateMatches from '@/components/CreateMatches.vue';
import DatePicker from '@/components/DatePicker.vue';
import ListPickerItems from '@/components/ListPickerItems.vue';
import { useApp, useDevice, usePeople, useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import { useCreateDialog } from '@/composables/useCreateDialog.ts';
import {
  createDefaults,
  createListOptions,
  duplicateRows,
  initialTitle,
  linkCandidates,
  subtaskPrefill,
  type CreateContext,
  type DuplicatesView,
  type LinkSide,
} from '@/display/create-display.ts';
import type { DetailList } from '@/display/task-detail-display.ts';
import { errorKey } from '@/forms/account-forms.ts';
import { CreateEntry, createTask, linkTask, type CreateTarget } from '@/forms/create-task.ts';
import {
  createDateFields,
  otherDatesOf,
  dateChips,
  pickerValueOf,
  pickerValuesOf,
  type PickerKind,
  type PickerResult,
  type PickerValue,
} from '@/forms/date-picker.ts';
import { hour12Of } from '@/display/date-text.ts';
import { changeSettings } from '@/forms/setting-changes.ts';
import { openedState, withDialog } from '@/shell/dialogs.ts';
import { returnFocus } from '@/shell/focus-return.ts';

// Mounted once in the layout, opened through useCreateDialog. Each task added is held with an Undo
// notice naming it; the dialog then stays open for the next, or closes, as the setting says.
const { state, controller } = useApp();
const device = useDevice();
const settings = useSettings();
const route = useRoute();
const router = useRouter();
const $q = useQuasar();
const phone = computed(() => $q.screen.lt.sm);
const dialog = useCreateDialog();
const { context, sheetHeight } = dialog;

const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));

/** Matches shown: three on phones, where they float above the sheet; more on wide screens. */
const MATCHES_SHOWN = { phone: 3, wide: 5 };
/** How many matches are counted, for "+N more". */
const MATCHES_COUNTED = 100;

const entry = reactive(
  new CreateEntry<CreateTarget>(async (title, notes, target) => {
    const current = ready.value;
    if (current === null) return { ok: false, errors: [{ field: 'listId', code: 'forbidden' }] };
    return createTask(current.undo, current.replica, target, title, notes);
  }),
);

const settingError = ref<string | null>(null);

// The dates for the next task, from the pickers: the date (schedule), the deadline and, from ⋯,
// the prioritize date and duration. They clear once the task is added, like the box.
const { today, timeZone } = useClock();
const emptyDates = (): Record<PickerKind, PickerValue> => ({
  schedule: pickerValueOf(null, null, timeZone.value),
  deadline: pickerValueOf(null, null, timeZone.value),
  prioritize: pickerValueOf(null, null, timeZone.value),
});
const dateValues = ref<Record<PickerKind, PickerValue>>(emptyDates());
// The schedule's repeat for the next task, set with the task in the same action; `start` when it
// was typed with its first occurrence.
const repeat = ref<{ rule: Recurrence; start?: string } | null>(null);

/** A picker's change: a date (a typed one-off replaces the repeat), or the repeat itself. */
function pick(result: PickerResult): void {
  const kind = pickerKind.value;
  if (result.kind === 'dates') {
    dateValues.value[kind] = result.value;
    if (result.replacesRepeat) repeat.value = null;
    return;
  }
  if (result.rule === null) {
    repeat.value = null;
    return;
  }
  repeat.value =
    result.start === undefined ? { rule: result.rule } : { rule: result.rule, start: result.start };
  // The typed first occurrence shows on the date chip.
  if (result.start !== undefined) {
    const duration = dateValues.value.schedule.duration?.toString() ?? null;
    dateValues.value.schedule = pickerValueOf(result.start, duration, timeZone.value);
  }
}
const pickerKind = ref<PickerKind>('schedule');
const picker = ref<InstanceType<typeof DatePicker> | null>(null);
const optionsButton = ref<QBtn | null>(null);
const optionsAnchor = computed(
  () => (optionsButton.value?.$el as HTMLElement | undefined) ?? document.body,
);

const { t, locale } = useI18n();

/** The date and deadline chips, and the prioritize date's once it is set. */
const dateChipList = computed(() =>
  dateChips(
    dateValues.value,
    {
      locale: locale.value,
      timeZone: timeZone.value,
      hour12: hour12Of(settings.value.timeFormat),
      today: today.value,
    },
    t,
    repeat.value?.rule ?? null,
  ),
);

/** Opens the picker for `kind` next to `anchor`. */
function openPicker(kind: PickerKind, anchor: HTMLElement): void {
  pickerKind.value = kind;
  void nextTick(() => picker.value?.open(anchor));
}

// The list the next task goes to: the defaults each time the dialog opens, then as picked.
const listId = ref<Id | null>(null);
// What had focus when the dialog opened, to go back to when it closes.
let opener: HTMLElement | null = null;

// What it was opened with: it stays while the dialog closes, so it doesn't change as it fades.
const shown = shallowRef<CreateContext | null>(null);

watch(context, (opened) => {
  if (opened !== null) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    shown.value = opened;
  }
  if (opened === null || ready.value === null || device.value === null) return;
  entry.reset();
  dateValues.value = emptyDates();
  repeat.value = null;
  entry.type(initialTitle(opened));
  // Converting a subtask: its title and the original's dates, all still editable.
  const prefill = subtaskPrefill(opened, device.value);
  if (prefill !== null) {
    entry.type(prefill.title);
    dateValues.value = pickerValuesOf(prefill.dates, timeZone.value);
  }
  settingError.value = null;
  listId.value = createDefaults(opened, device.value, ready.value.me, settings.value).listId;
});

// Shared lists say who owns them, by the names the app core knows (task detail asks for them).
const person = usePeople();
const lists = computed<DetailList[]>(() => {
  if (ready.value === null || device.value === null) return [];
  const people = new Map<Id, Person>();
  for (const { ownerId } of device.value.lists.values()) {
    const found = person.value(ownerId);
    if (found !== null) people.set(ownerId, found);
  }
  return createListOptions(device.value, ready.value.me, people);
});
const list = computed(() => lists.value.find((option) => option.id === listId.value) ?? null);
const picking = ref(false);

function pickList(picked: DetailList): void {
  listId.value = picked.id;
  picking.value = false;
}

/** Opened from task detail: the task and side a new or chosen task is linked to. */
const link = computed(() => {
  const opened = shown.value;
  return opened?.kind === 'linked' ? { taskId: opened.taskId, side: opened.side } : null;
});
/** Opened to convert a subtask: the original task and the subtask, or null. */
const converted = computed(() => {
  const opened = shown.value;
  return opened?.kind === 'fromSubtask'
    ? { taskId: opened.taskId, subtaskId: opened.subtaskId }
    : null;
});
/** The line saying what is being converted, or null. */
const converting = computed(() =>
  converted.value === null
    ? null
    : t('create.convertingSubtask', {
        title: device.value?.tasks.get(converted.value.taskId)?.title ?? '',
      }),
);
/** What the dialog says it links to: its name and heading (wide screens), or a line (phones). */
const linkedTo = computed(() => {
  if (link.value === null) return null;
  const title = device.value?.tasks.get(link.value.taskId)?.title ?? '';
  return link.value.side === 'prerequisite'
    ? {
        heading: t('create.addingPrerequisite', { title }),
        line: t('create.prerequisiteOf', { title }),
      }
    : {
        heading: t('create.addingPostrequisite', { title }),
        line: t('create.postrequisiteOf', { title }),
      };
});

// Recomputed as the title changes, and on every change the controller announces: tasks changing,
// and the search index finishing a large batch (searches made before then scan titles only).
const hits = computed(() => {
  void state.value;
  return ready.value === null ? [] : ready.value.search.titles(entry.title, MATCHES_COUNTED);
});
const duplicates = computed<DuplicatesView>(() => {
  if (device.value === null) return { rows: [], total: 0, more: 0 };
  const limit = phone.value ? MATCHES_SHOWN.phone : MATCHES_SHOWN.wide;
  return duplicateRows(hits.value, device.value, limit);
});
/** Linking: which matches can't be linked, and why. Only those shown are checked. */
const candidates = computed<{
  side: LinkSide;
  disabled: ReadonlyMap<Id, LinkRejection['code'] | null>;
} | null>(() => {
  const opened = shown.value;
  if (opened?.kind !== 'linked' || ready.value === null || device.value === null) return null;
  const rows = new Set(duplicates.value.rows.map((row) => row.taskId));
  const checked = linkCandidates(
    hits.value.filter((hit) => rows.has(hit.taskId)),
    opened,
    device.value,
    ready.value.me,
  );
  return {
    side: opened.side,
    disabled: new Map(checked.map((candidate) => [candidate.taskId, candidate.disabled])),
  };
});

const keepOpen = computed(() => settings.value.keepCreateOpen);

async function setKeepOpen(value: boolean): Promise<void> {
  settingError.value = await changeSettings(controller, [{ field: 'keepCreateOpen', value }]);
}

const titleInput = ref<QInput | null>(null);
const notesInput = ref<QInput | null>(null);

function focusTitle(): void {
  titleInput.value?.focus();
}

/** Enter adds the task; Shift+Enter moves to the notes, as Tab does. */
function onTitleEnter(event: KeyboardEvent): void {
  if (event.isComposing) return;
  event.preventDefault();
  if (event.shiftKey) {
    notesInput.value?.focus();
    return;
  }
  void submit();
}

async function submit(): Promise<void> {
  if (listId.value === null) return;
  // Focus stays in the box (the phone's ↑ and Add would take it), ready for the next task.
  focusTitle();
  const added = dateValues.value;
  const addedRepeat = repeat.value;
  const dates = createDateFields(added, timeZone.value);
  dateValues.value = emptyDates();
  repeat.value = null;
  const from = converted.value;
  const result = await entry.submit({
    listId: listId.value,
    // The new task is a prerequisite of the original.
    link: from === null ? link.value : { taskId: from.taskId, side: 'prerequisite' },
    dates,
    ...(addedRepeat === null
      ? {}
      : {
          repeat: {
            ...addedRepeat,
            ctx: { now: Temporal.Now.instant(), timeZone: timeZone.value },
          },
        }),
    ...(from === null ? {} : { fromSubtask: from.subtaskId }),
  });
  // Not added: the dates come back with the title, unless new ones were set meanwhile.
  if (
    result !== 'created' &&
    Object.keys(createDateFields(dateValues.value, timeZone.value)).length === 0 &&
    repeat.value === null
  ) {
    dateValues.value = added;
    repeat.value = addedRepeat;
  }
  // Converting is one task: the dialog closes, whatever the keep-open setting says.
  if (result === 'created' && (!keepOpen.value || from !== null)) close();
}

/**
 * Once closed, Quasar puts focus back on what opened the dialog. If that has left the page (the
 * empty state's + Add task, gone once the first task is added), focus would be lost: it goes to
 * the first link on the page (the first task), or the page itself. Not if focus is elsewhere
 * already, e.g. in task detail after choosing a match.
 */
function onHidden(): void {
  const active = document.activeElement;
  if (active !== null && active !== document.body) return;
  returnFocus(opener, () => {
    const main = document.querySelector<HTMLElement>('main');
    if (main !== null && !main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    return [document.querySelector<HTMLElement>('main a[href]'), main];
  });
  opener = null;
}

function close(): void {
  picking.value = false;
  dialog.close();
}

/**
 * Opens a possible duplicate in task detail instead of creating a task; from task detail, links
 * it instead, then stays open for the next or closes, as after creating one.
 */
async function choose(taskId: Id): Promise<void> {
  const current = ready.value;
  if (link.value !== null) {
    if (current === null) return;
    const result = await linkTask(current.undo, current.replica, link.value, taskId);
    if (!result.ok) {
      entry.error = errorKey(result.rejection.code);
      return;
    }
    if (!keepOpen.value) {
      close();
      return;
    }
    entry.reset();
    focusTitle();
    return;
  }
  close();
  await nextTick();
  await router.push({
    query: withDialog(route.query, { kind: 'task', taskId }),
    state: openedState(),
  });
}
</script>

<style scoped>
.create {
  /* For the resize observer inside it. */
  position: relative;
}

.create.wide {
  width: 560px;
  max-width: 90vw;
}

/* On phones, the sheet and the matches above it fill the width; the dialog's own padding goes. */
.create.phone {
  max-width: 100vw;
}

.scroll-x {
  overflow-x: auto;
}

/* The line naming the task it links to, over the box, as in the wireframes. */
.linked-to {
  padding: 2px 4px 0;
}
</style>
