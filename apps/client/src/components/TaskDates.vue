<template>
  <!-- Wide screens: the Dates section of the side column, a row each for the schedule, deadline and
  prioritize date, each opening its picker; implied values sit under theirs, read-only. Phones: the
  dates are chips under the title, and "+ Add" offers the unset ones. -->
  <section v-if="!phone" :aria-label="$t('task.dates')" class="dates">
    <h2 class="text-overline muted q-my-none">{{ $t('task.dates') }}</h2>
    <div v-for="row in rows" :key="row.kind" class="attribute">
      <div class="muted label">{{ $t(`task.${row.kind}`) }}</div>
      <q-btn
        :ref="(el) => anchor(row.kind, el)"
        flat
        dense
        no-caps
        align="left"
        class="full-width date-button"
        :disable="!editable"
        :aria-label="ariaLabel(row)"
        :title="row.full ?? undefined"
        @click="openPicker(row.kind)"
      >
        <span v-if="row.text !== ''" class="text-weight-medium">
          {{ row.text }}
          <q-icon v-if="row.repeat !== null" name="repeat" size="16px" aria-hidden="true" />
        </span>
        <!-- Read-only (a viewer, or in the Trash): nothing to add. -->
        <span v-else-if="!editable" class="muted">{{ $t('task.dateNotSet') }}</span>
        <span v-else class="muted">
          <q-icon name="add" size="16px" aria-hidden="true" />{{ $t('task.addAttribute') }}
        </span>
      </q-btn>
      <div v-if="row.kind === 'deadline' && dates.overdue" class="flagged overdue">
        <q-icon name="flag" size="16px" aria-hidden="true" /> {{ $t('task.overdue') }}
      </div>
      <div v-if="row.kind === 'prioritize' && dates.highPriority" class="flagged">
        <q-icon name="priority_high" size="16px" aria-hidden="true" /> {{ $t('list.highPriority') }}
      </div>
      <div v-if="row.implied !== null" class="text-caption muted implied">
        {{ $t('task.impliedFrom', { when: render(row.implied.when) }) }}
        <router-link :to="linkTo(row.implied.fromTaskId)">{{ row.implied.fromTitle }}</router-link>
      </div>
      <div
        v-for="warned in row.kind === 'schedule' ? dates.scheduledAfter : []"
        :key="warned.taskId"
        class="text-caption flagged"
      >
        <q-icon name="warning" size="16px" aria-hidden="true" />
        {{ $t('task.scheduledAfter', { title: warned.title }) }}
      </div>
    </div>
  </section>

  <template v-else>
    <q-chip
      v-for="row in set"
      :key="row.kind"
      :ref="(el) => anchor(row.kind, el)"
      :clickable="editable"
      :icon="ICONS[row.kind]"
      :icon-right="row.repeat !== null ? 'repeat' : undefined"
      :color="row.kind === 'deadline' && dates.overdueOn === 'deadline' ? 'negative' : undefined"
      :text-color="row.kind === 'deadline' && dates.overdueOn === 'deadline' ? 'white' : undefined"
      :label="
        row.kind === 'deadline' && dates.overdueOn === 'deadline'
          ? `${$t('task.overdue')}: ${row.text}`
          : row.text
      "
      :aria-label="ariaLabel(row)"
      @click="editable && openPicker(row.kind)"
    />
    <q-chip
      v-for="row in impliedRows"
      :key="`implied-${row.kind}`"
      outline
      clickable
      :to="linkTo(row.implied.fromTaskId)"
      :icon="ICONS[row.kind]"
      :class="{ overdue: row.kind === 'deadline' && dates.overdueOn === 'implied' }"
      :label="
        (row.kind === 'deadline' && dates.overdueOn === 'implied'
          ? `${$t('task.overdue')}: `
          : '') +
        `${$t('task.impliedFrom', { when: render(row.implied.when) })} ${row.implied.fromTitle}`
      "
    />
    <q-chip
      v-if="dates.highPriority"
      outline
      icon="priority_high"
      :label="$t('list.highPriority')"
    />
    <q-chip
      v-if="editable && unset.length > 0"
      outline
      clickable
      icon="add"
      :label="$t('task.addAttribute')"
      aria-haspopup="menu"
    >
      <q-menu>
        <q-list dense style="min-width: 160px">
          <q-item
            v-for="row in unset"
            :key="row.kind"
            v-close-popup
            clickable
            role="menuitem"
            @click="openPicker(row.kind)"
          >
            <q-item-section side><q-icon :name="ICONS[row.kind]" /></q-item-section>
            <q-item-section>{{ $t(`task.${row.kind}`) }}</q-item-section>
          </q-item>
        </q-list>
      </q-menu>
    </q-chip>
    <div
      v-for="warned in dates.scheduledAfter"
      :key="warned.taskId"
      class="col-12 text-caption flagged"
    >
      <q-icon name="warning" size="16px" aria-hidden="true" />
      {{ $t('task.scheduledAfter', { title: warned.title }) }}
    </div>
  </template>

  <DatePicker
    ref="picker"
    :kind="active"
    :model-value="values[active]"
    :other-dates="otherDatesOf(values, active)"
    :repeat="active === 'schedule' && dates.recurring ? dates.recurrence : null"
    :occurrence="dates.occurrence"
    @custom-repeat="(open: boolean) => base.customRepeat(open)"
    @pick="change"
  />
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import type { ComponentPublicInstance } from 'vue';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RouteLocationRaw } from 'vue-router';
import DatePicker from '@/components/DatePicker.vue';
import { useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import { hour12Of, renderText, type Text } from '@/display/date-text.ts';
import { detailDateLines, type DetailDates } from '@/display/task-detail-display.ts';
import {
  dropHeld,
  otherDatesOf,
  settleHeld,
  type HeldValues,
  pickerValuesOf,
  type PickerKind,
  type PickerResult,
  type PickerValue,
} from '@/forms/date-picker.ts';
import { PickerBase, type PickerBasis, type PickerField } from '@/forms/edit-base.ts';

// A task's dates in task detail (Edit a task and Schedule specs). The edits go up as `change`:
// the dialog makes them, as held edits with an Undo notice.
const props = defineProps<{
  dates: DetailDates;
  editable: boolean;
  phone: boolean;
  /** Where choosing the task an implied date comes from goes. */
  linkTo: (taskId: string) => RouteLocationRaw;
  /** The operation behind a field of the task now. */
  writer: (field: PickerField) => Id | null;
  /** Makes the edit (dates, or the schedule's repeat); false when it was refused. */
  save: (kind: PickerKind, result: PickerResult, basedOn: PickerBasis) => Promise<boolean>;
  /** Opens a picker once the task's title, which can set dates, is saved. */
  whenSaved: (open: (taskId: Id, isStillShown: () => boolean) => Promise<void>) => Promise<void>;
}>();

const ICONS: Record<PickerKind, string> = {
  schedule: 'event',
  deadline: 'flag',
  prioritize: 'notification_important',
};

const { t, locale } = useI18n();
const settings = useSettings();
const { today, timeZone } = useClock();

// What the picker was last set to, until the task shows it: clicks made faster than the edit
// reaches the task (a date, then a time) build on each other instead of on the old value. A
// refused edit drops its value (forms/date-picker.ts holds the rules).
const typed = ref<HeldValues>({});
let inFlight = 0;
const shown = (): Record<PickerKind, PickerValue> => pickerValuesOf(props.dates, timeZone.value);
watch(
  () => props.dates,
  () => {
    typed.value = settleHeld(typed.value, shown(), inFlight > 0);
  },
);
const values = computed(() => ({ ...pickerValuesOf(props.dates, timeZone.value), ...typed.value }));
const base = new PickerBase((field) => props.writer(field));
async function change(result: PickerResult): Promise<void> {
  const kind = active.value;
  const basedOn = base.picking(typed.value[kind] !== undefined);
  // A repeat moves the schedule to its first occurrence: nothing to hold, the task shows it.
  if (result.kind === 'repeat') {
    await props.save(kind, result, basedOn);
    return;
  }
  typed.value = { ...typed.value, [kind]: result.value };
  inFlight += 1;
  const saved = await props.save(kind, result, basedOn);
  inFlight -= 1;
  typed.value = saved
    ? settleHeld(typed.value, shown(), inFlight > 0)
    : dropHeld(typed.value, kind);
}
const lines = computed(() =>
  detailDateLines(props.dates, {
    locale: locale.value,
    timeZone: timeZone.value,
    hour12: hour12Of(settings.value.timeFormat),
    today: today.value,
  }),
);

function render(text: Text | null): string {
  return renderText(t, text);
}

interface Row {
  kind: PickerKind;
  /** What it says; '' when unset. */
  text: string;
  /** The full date, for hovering. */
  full: string | null;
  /** How the schedule repeats, already in `text`; null when it doesn't. */
  repeat: string | null;
  implied: { when: Text; fromTaskId: string; fromTitle: string } | null;
}

const rows = computed((): Row[] => {
  const l = lines.value;
  return [
    {
      kind: 'schedule',
      text: [...l.schedule, ...(l.repeat === null ? [] : [l.repeat])].map(render).join(' · '),
      full: l.full.schedule,
      repeat: l.repeat === null ? null : render(l.repeat),
      implied: null,
    },
    {
      kind: 'deadline',
      text: render(l.deadline),
      full: l.full.deadline,
      repeat: null,
      implied: l.impliedDeadline,
    },
    {
      kind: 'prioritize',
      text: render(l.prioritizeDate),
      full: l.full.prioritizeDate,
      repeat: null,
      implied: l.impliedPrioritizeDate,
    },
  ];
});
const set = computed(() => rows.value.filter((row) => row.text !== ''));
const unset = computed(() => rows.value.filter((row) => row.text === ''));
const impliedRows = computed(() =>
  rows.value.flatMap((row) =>
    row.implied === null ? [] : [{ kind: row.kind, implied: row.implied }],
  ),
);

function ariaLabel(row: Row): string {
  return t('task.dateRow', {
    field: t(`task.${row.kind}`),
    value: row.text === '' ? t('task.dateNotSet') : row.text,
  });
}

// The button or chip each picker opens from, and gets focus back when it closes.
const anchors = new Map<PickerKind, HTMLElement>();
function anchor(kind: PickerKind, el: Element | ComponentPublicInstance | null): void {
  const element = el instanceof Element ? el : (el?.$el as HTMLElement | undefined);
  if (element instanceof HTMLElement) anchors.set(kind, element);
  else anchors.delete(kind);
}

const picker = ref<InstanceType<typeof DatePicker> | null>(null);
const active = ref<PickerKind>('schedule');

/** Opens the picker for `kind`; the sheet on phones needs no anchor, so a missing one is fine. */
async function openPicker(kind: PickerKind): Promise<void> {
  await props.whenSaved(async (_taskId, isStillShown) => {
    if (!props.editable) return;
    active.value = kind;
    typed.value = {};
    await nextTick();
    if (isStillShown()) picker.value?.open(anchors.get(kind) ?? document.body);
  });
}
defineExpose({ open: openPicker });
</script>

<style scoped>
.attribute {
  border-bottom: 1px solid rgba(128, 128, 128, 0.2);
  padding: 2px 0;
}

.label {
  font-size: 0.75rem;
  padding: 4px 4px 0;
}

/* Long values wrap in the narrow column. */
.date-button :deep(.q-btn__content) {
  white-space: normal;
  text-align: left;
}

.flagged {
  padding: 0 4px 4px;
}

.implied {
  padding: 0 4px 4px;
}

/* Red, with the word beside it; chosen per theme to keep 4.5:1 on the page (as in lists). */
.overdue {
  color: #b00020;
  font-weight: 500;
}

.body--dark .overdue {
  color: #ff8a80;
}
</style>
