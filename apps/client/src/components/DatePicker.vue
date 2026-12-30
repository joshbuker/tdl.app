<template>
  <!-- A popover on wide screens, a bottom sheet on phones. `open(target)` shows it; focus moves in
  when it opens and back to the target when it closes (Quasar's menu and dialog do both). -->
  <component
    :is="phone ? QDialog : QMenu"
    class="date-picker-popup"
    v-model="shown"
    @show="focusTyped"
    @hide="emit('hidden')"
    v-bind="
      phone
        ? { position: 'bottom', 'aria-label': title }
        : {
            target,
            noParentEvent: true,
            anchor: 'top left',
            self: 'top right',
            offset,
            role: 'dialog',
            'aria-label': title,
          }
    "
  >
    <!-- The dialog role is on the sheet (QDialog's own) or the popover, not here: a second one
    would nest. -->
    <q-card class="date-picker" :class="{ popover: !phone, main: view === 'main' }">
      <q-card-section class="q-pb-none">
        <div class="text-subtitle1 text-weight-bold">
          {{ view === 'custom' ? $t('datePicker.custom.title') : title }}
        </div>
      </q-card-section>

      <!-- Type a date ("monday 3pm") or, in the schedule, a repeat ("every saturday"); the line
      under it says what was understood, and Enter saves that. It stays put while the rest scrolls. -->
      <div v-if="view === 'main'" class="q-px-md q-pt-sm typed">
        <q-input
          ref="typedInput"
          v-model="typed"
          dense
          outlined
          autocomplete="off"
          :aria-label="$t('datePicker.typed.label')"
          :aria-describedby="typedLineId"
          :placeholder="placeholder"
          @keydown.enter.prevent="saveTyped"
          @keyup.enter="closeTyped"
        />
        <div
          :id="typedLineId"
          class="typed-line"
          :class="typedState.kind === 'understood' ? 'text-primary' : 'text-negative'"
          aria-live="polite"
        >
          {{ typedLine }}
        </div>
      </div>

      <div v-if="view === 'custom' && custom !== null" class="date-picker-body scroll">
        <RepeatCustom
          :model-value="custom"
          :summary="customLines"
          :week-start="weekStart"
          :phone="phone"
          @update:model-value="(value: CustomRepeat) => (custom = value)"
          @save="saveCustom"
          @cancel="closeCustom"
        />
      </div>

      <div v-else ref="body" class="date-picker-body scroll">
        <q-list dense role="group" :aria-label="title">
          <q-item
            v-for="choice in choices"
            :key="choice.id"
            v-close-popup
            clickable
            class="quick"
            @click="pickQuick(choice.date)"
          >
            <q-item-section side class="quick-icon">
              <q-icon :name="QUICK_ICONS[choice.id]" size="18px" aria-hidden="true" />
            </q-item-section>
            <q-item-section>{{ quickLabel(choice.id) }}</q-item-section>
            <q-item-section v-if="choice.date !== null" side class="text-grey-5">
              {{ dayLabel(choice.date, locale) }}
            </q-item-section>
          </q-item>
        </q-list>
        <q-separator />

        <q-date
          :model-value="calendarDay(modelValue.date)"
          mask="YYYY-MM-DD"
          minimal
          flat
          no-unset
          color="secondary"
          :locale="calendarNames"
          :first-day-of-week="weekStart % 7"
          :events="marks.events"
          :event-color="marks.colorOf"
          :default-year-month="defaultMonth"
          :aria-label="$t('datePicker.month')"
          @update:model-value="pickDate"
        />

        <!-- Time, Duration and Repeat: a row each, showing what's set and opening its choices. One
        is open at a time, so the picker stays short. -->
        <div v-if="!dayOnly" class="q-px-md q-pb-sm">
          <q-separator />
          <div class="row no-wrap items-center">
            <q-btn
              flat
              dense
              no-caps
              align="between"
              class="col attribute-row"
              :aria-expanded="section === 'time'"
              :aria-label="rowLabel($t('datePicker.time'), timeValue)"
              @click="toggle('time')"
            >
              <span>{{ $t('datePicker.time') }}</span>
              <span v-if="timeValue !== null" class="text-weight-bold">{{ timeValue }}</span>
              <span v-else class="text-grey-5">
                <q-icon name="add" size="16px" aria-hidden="true" />{{ $t('task.addAttribute') }}
              </span>
            </q-btn>
            <q-btn
              v-if="timeValue !== null"
              flat
              dense
              round
              size="sm"
              icon="close"
              :aria-label="$t('datePicker.clearTime')"
              @click="pickTime(null)"
            />
          </div>
          <div v-if="section === 'time'" data-row-choices class="q-pb-sm">
            <div class="row q-gutter-xs" role="group" :aria-label="$t('datePicker.time')">
              <q-btn
                v-for="choice in TIME_CHOICES"
                :key="choice"
                dense
                no-caps
                rounded
                class="choice"
                :outline="!timeIs(choice)"
                :color="timeIs(choice) ? 'secondary' : undefined"
                :aria-pressed="timeIs(choice)"
                :label="timeChoiceText(choice, locale, hour12)"
                @click="pickTime(timeOfText(choice))"
              />
              <q-btn
                dense
                no-caps
                rounded
                class="choice"
                outline
                :aria-expanded="otherTime"
                :label="$t('datePicker.other')"
                @click="otherTime = !otherTime"
              />
            </div>
            <q-time
              v-if="otherTime"
              :model-value="modelValue.time?.toString({ smallestUnit: 'minute' }) ?? null"
              mask="HH:mm"
              flat
              :format24h="format24h"
              @update:model-value="(v: string | null) => pickTime(timeOfText(v))"
            />
            <div v-if="timeError" class="text-negative q-mt-xs" role="alert">
              {{ $t('datePicker.timeNeedsDate') }}
            </div>
          </div>

          <template v-if="hasDuration">
            <q-separator />
            <div class="row no-wrap items-center">
              <q-btn
                flat
                dense
                no-caps
                align="between"
                class="col attribute-row"
                :aria-expanded="section === 'duration'"
                :aria-label="rowLabel($t('datePicker.duration'), durationValue)"
                @click="toggle('duration')"
              >
                <span>{{ $t('datePicker.duration') }}</span>
                <span v-if="durationValue !== null" class="text-weight-bold">{{
                  durationValue
                }}</span>
                <span v-else class="text-grey-5">
                  <q-icon name="add" size="16px" aria-hidden="true" />{{ $t('task.addAttribute') }}
                </span>
              </q-btn>
              <q-btn
                v-if="durationValue !== null"
                flat
                dense
                round
                size="sm"
                icon="close"
                :aria-label="$t('datePicker.clearDuration')"
                @click="pickDuration(null)"
              />
            </div>
            <div v-if="section === 'duration'" data-row-choices class="q-pb-sm">
              <div class="row q-gutter-xs" role="group" :aria-label="$t('datePicker.duration')">
                <q-btn
                  v-for="choice in durationChoices"
                  :key="choice.id"
                  dense
                  no-caps
                  rounded
                  class="choice"
                  :outline="!choice.on"
                  :color="choice.on ? 'secondary' : undefined"
                  :aria-pressed="choice.on"
                  :label="choice.label"
                  @click="pickDuration(choice.on ? null : choice.duration)"
                />
                <q-btn
                  dense
                  no-caps
                  rounded
                  class="choice"
                  outline
                  :aria-expanded="otherDuration"
                  :label="$t('datePicker.other')"
                  @click="otherDuration = !otherDuration"
                />
              </div>
              <form
                v-if="otherDuration"
                class="row items-center q-gutter-xs q-mt-xs"
                @submit.prevent="setCustom"
              >
                <q-input
                  v-model.number="amount"
                  type="number"
                  dense
                  outlined
                  min="1"
                  class="amount"
                  :label="$t('datePicker.amount')"
                  :error="durationError"
                  :error-message="$t('datePicker.durationInvalid')"
                />
                <q-btn-toggle
                  v-model="unit"
                  dense
                  no-caps
                  toggle-color="secondary"
                  :aria-label="$t('datePicker.unit.label')"
                  :options="unitOptions"
                />
                <q-btn
                  dense
                  no-caps
                  color="secondary"
                  type="submit"
                  :label="$t('datePicker.set')"
                />
              </form>
            </div>
          </template>

          <!-- The schedule's Repeat: quick repeats worded from its date, Custom, Don't repeat. -->
          <template v-if="showsRepeat(kind, repeatable)">
            <q-separator />
            <q-btn
              flat
              dense
              no-caps
              align="between"
              class="full-width attribute-row"
              icon-right="arrow_drop_down"
              :aria-expanded="section === 'repeat'"
              :aria-label="rowLabel($t('datePicker.repeat.label'), repeatLabel)"
              @click="toggle('repeat')"
            >
              <span class="col text-left">
                <q-icon name="repeat" size="16px" aria-hidden="true" />
                {{ $t('datePicker.repeat.label') }}
              </span>
              <span class="text-weight-bold">{{ repeatLabel }}</span>
            </q-btn>
            <q-list
              v-if="section === 'repeat'"
              data-row-choices
              dense
              class="repeat-menu"
              role="group"
              :aria-label="$t('datePicker.repeat.label')"
            >
              <q-item
                v-for="choice in repeatChoices"
                :key="choice.id"
                clickable
                class="quick"
                :active="choice.on"
                :aria-label="choice.text"
                @click="pickRepeat(choice.rule)"
              >
                <q-item-section>{{ choice.label }}</q-item-section>
                <q-item-section v-if="choice.detail !== ''" side class="text-grey-5">
                  {{ choice.detail }}
                </q-item-section>
              </q-item>
              <q-item clickable class="quick" @click="openCustom">
                <q-item-section>{{ $t('datePicker.repeat.custom') }}</q-item-section>
              </q-item>
              <q-item v-if="repeat !== null" clickable class="quick" @click="pickRepeat(null)">
                <q-item-section>{{ $t('datePicker.repeat.none') }}</q-item-section>
              </q-item>
            </q-list>
          </template>
        </div>
      </div>

      <q-card-actions v-if="phone && view === 'main'" align="right">
        <q-btn v-close-popup flat no-caps :label="$t('datePicker.done')" />
      </q-card-actions>
    </q-card>
  </component>
</template>

<script setup lang="ts">
import { parseDateValue, type Recurrence } from '@tdl/domain';
import { durationText, hour12Of, renderText, scheduleText } from '../display/date-text.ts';
import { recurrenceText } from '../display/recurrence-text.ts';
import { QDialog, QInput, QMenu, useQuasar } from 'quasar';
import { computed, nextTick, ref, useId } from 'vue';
import RepeatCustom from './RepeatCustom.vue';
import { useI18n } from 'vue-i18n';
import { useSettings } from '../composables/useApp.ts';
import { useClock } from '../composables/useClock.ts';
import {
  calendarDay,
  calendarMarks,
  calendarLocale,
  customDurationOf,
  dayLabel,
  nextRepeatDay,
  defaultMonthText,
  durationChoicesFor,
  pickedDates,
  pickerHasDuration,
  plainDateOfCalendar,
  quickChoices,
  TIME_CHOICES,
  timeOfText,
  timeChoiceText,
  typedDate,
  showsRepeat,
  storedDate,
  uses24Hour,
  withDate,
  withDuration,
  withTime,
  type PickerKind,
  type PickerResult,
  type QuickChoice,
  type PickerValue,
} from '../forms/date-picker.ts';
import {
  customRepeatOf,
  customSummary,
  repeatFrom,
  repeatMenu,
  ruleOf,
  type CustomRepeat,
} from '../forms/repeat-picker.ts';
import { weekStartOf } from '../display/week-start.ts';

const props = withDefaults(
  defineProps<{
    kind: PickerKind;
    modelValue: PickerValue;
    otherDates: { date: Temporal.PlainDate; kind: PickerKind }[];
    /** How the schedule repeats now, or null; only the schedule's picker shows it. */
    repeat?: Recurrence | null;
    /** The occurrence a repeating task is on, when its schedule may have been moved from it. */
    occurrence?: string | null;
    /** False for a task that will be linked: no Repeat row, and a typed repeat is refused. */
    repeatable?: boolean;
    /** Asks for a day and nothing else, which picking one answers: no time, and no "No date". */
    dayOnly?: boolean;
    /** What it's for, when that isn't one of a task's dates. */
    heading?: string | null;
  }>(),
  { repeat: null, occurrence: null, repeatable: true, dayOnly: false, heading: null },
);
const emit = defineEmits<{
  /** A change to save: dates, or a repeat (see `PickerResult`). */
  pick: [result: PickerResult];
  /** The Custom repeat form opened, with a copy of `repeat`, or closed. */
  customRepeat: [open: boolean];
  error: ['time-needs-date'];
  /** It has closed, and focus is back on what it opened from, if that's still on the page. */
  hidden: [];
}>();

const $q = useQuasar();
const { t, locale: localeRef } = useI18n();
const locale = computed(() => localeRef.value);
const settings = useSettings();
const { today, now, timeZone } = useClock();

const phone = computed(() => $q.screen.lt.sm);
const shown = ref(false);
const target = ref<HTMLElement | undefined>(undefined);
// The popover's top is level with the window's, so all of it fits; it sits beside the trigger.
const offset = ref<[number, number]>([0, 0]);
const otherTime = ref(false);
const otherDuration = ref(false);
const timeError = ref(false);
// A number field gives '' when emptied.
const amount = ref<number | ''>('');
const unit = ref<'minutes' | 'hours' | 'days'>('minutes');
const durationError = ref(false);

// Which row is open: Time, Duration, Repeat, or none.
type Section = 'time' | 'duration' | 'repeat';
const section = ref<Section | null>(null);
const body = ref<HTMLElement | null>(null);

// The text box and the Custom form.
const typed = ref('');
const typedInput = ref<QInput | null>(null);
const typedLineId = `typed-line-${useId()}`;
const view = ref<'main' | 'custom'>('main');
const custom = ref<CustomRepeat | null>(null);

/** Shows the picker next to `anchor` (a popover), or as a bottom sheet on phones. */
function open(anchor: HTMLElement): void {
  target.value = anchor;
  offset.value = [0, anchor.getBoundingClientRect().top - 8];
  timeError.value = false;
  typed.value = '';
  savedTyped = false;
  section.value = null;
  otherTime.value = false;
  otherDuration.value = false;
  closeCustom();
  shown.value = true;
}
/**
 * On desktop the text box has focus once the picker shows, ready for typing. Not on phones, where
 * the on-screen keyboard would cover the calendar and the choices; the sheet itself has focus.
 */
function focusTyped(): void {
  if (!phone.value) typedInput.value?.focus();
}
function close(): void {
  shown.value = false;
}
defineExpose({ open, close });

/** Opens a row's choices and closes any other's; closes them when they're open. */
function toggle(row: Section): void {
  timeError.value = false;
  section.value = section.value === row ? null : row;
  // The last rows open below the fold in a short window.
  void nextTick(() =>
    body.value?.querySelector('[data-row-choices]')?.scrollIntoView({ block: 'nearest' }),
  );
}
/** "Time: 9:00 AM", or "Time: not set". */
function rowLabel(field: string, value: string | null): string {
  return t('task.dateRow', { field, value: value ?? t('task.dateNotSet') });
}

const weekStart = computed(() => weekStartOf(settings.value.weekStart, locale.value));
const hour12 = computed(() => hour12Of(settings.value.timeFormat));
const format24h = computed(() => uses24Hour(hour12.value, locale.value));
const calendarNames = computed(() => calendarLocale(locale.value));
const choices = computed(() =>
  quickChoices(today.value, weekStart.value, props.kind).filter(
    ({ date }) => !props.dayOnly || date !== null,
  ),
);
const nextRepeat = computed(() => {
  void now.value;
  const stored = storedDate(props.modelValue, timeZone.value);
  return nextRepeatDay(
    props.repeat,
    stored.ok ? stored.value : null,
    props.occurrence,
    occurrenceContext(),
  );
});
const marks = computed(() => calendarMarks(today.value, props.otherDates, nextRepeat.value));
const defaultMonth = computed(() => defaultMonthText(props.modelValue.date ?? today.value));
const title = computed(() => props.heading ?? t(`datePicker.title.${props.kind}`));
const placeholder = computed(() => {
  if (props.dayOnly) return t('datePicker.typed.placeholderDay');
  return props.kind === 'schedule'
    ? t('datePicker.typed.placeholder')
    : t('datePicker.typed.placeholderOneOff');
});
const hasDuration = computed(() => pickerHasDuration(props.kind));

const QUICK_ICONS: Record<QuickChoice['id'], string> = {
  today: 'today',
  tomorrow: 'arrow_forward',
  weekend: 'weekend',
  nextWeek: 'next_week',
  endOfNextWeek: 'next_week',
  none: 'block',
};
function quickLabel(id: QuickChoice['id']): string {
  return id === 'none' ? t(`datePicker.none.${props.kind}`) : t(`datePicker.quick.${id}`);
}
function timeText(time: Temporal.PlainTime): string {
  return timeChoiceText(time.toString({ smallestUnit: 'minute' }), locale.value, hour12.value);
}
const timeValue = computed(() =>
  props.modelValue.time === null ? null : timeText(props.modelValue.time),
);
const durationValue = computed(() =>
  props.modelValue.duration === null ? null : render(durationText(props.modelValue.duration)),
);
function timeIs(choice: string): boolean {
  return props.modelValue.time?.toString({ smallestUnit: 'minute' }) === choice;
}

const durationChoices = computed(() =>
  durationChoicesFor(props.modelValue.duration?.toString() ?? null).map((choice) => {
    const text = durationText(choice.duration);
    return { ...choice, label: 'key' in text ? t(text.key, text.params ?? {}) : text.text };
  }),
);
const unitOptions = computed(() =>
  (['minutes', 'hours', 'days'] as const).map((value) => ({
    value,
    label: t(`datePicker.unit.${value}`),
  })),
);

const textOptions = computed(() => ({
  locale: locale.value,
  timeZone: timeZone.value,
  hour12: hour12.value,
  today: today.value,
}));
const occurrenceContext = () => ({ now: Temporal.Now.instant(), timeZone: timeZone.value });
function render(text: Parameters<typeof renderText>[1]): string {
  return renderText(t, text);
}

const typedState = computed(() => {
  void now.value;
  return typedDate(
    typed.value,
    props.kind,
    props.modelValue,
    {
      ...occurrenceContext(),
      weekStart: weekStart.value,
      recurring: props.repeat !== null,
      repeatable: props.repeatable,
      dayOnly: props.dayOnly,
    },
    textOptions.value,
  );
});
const typedLine = computed(() => {
  const state = typedState.value;
  switch (state.kind) {
    case 'empty':
      return '';
    case 'none':
      return t('datePicker.typed.notUnderstood');
    case 'rejected':
      return t(`errors.${state.code}`);
    case 'understood':
      return render(state.line);
  }
});
/** Enter saves what the line shows; nothing when it isn't understood. */
function saveTyped(event: KeyboardEvent): void {
  if (event.isComposing) return;
  const state = typedState.value;
  if (state.kind !== 'understood') return;
  emit('pick', state.result);
  savedTyped = true;
}
/**
 * Closes once Enter is released, not when it's pressed: closing gives focus back to the chip that
 * opened the picker, and a chip opens on Enter's release, so it would open the picker again.
 */
let savedTyped = false;
function closeTyped(): void {
  if (savedTyped) close();
}

/** Where the Repeat menu's choices start from: the schedule's date and time, else today. */
const from = computed(() => {
  const stored = storedDate(props.modelValue, timeZone.value);
  return repeatFrom(stored.ok ? stored.value : null, occurrenceContext());
});
const repeatLabel = computed(() =>
  props.repeat === null
    ? t('datePicker.repeat.none')
    : render(recurrenceText(props.repeat, textOptions.value)),
);
const repeatChoices = computed(() =>
  repeatMenu(from.value, props.repeat, textOptions.value).map((choice) => {
    const label = render(choice.label);
    const detail = render(choice.detail);
    return { ...choice, label, detail, text: detail === '' ? label : `${label} ${detail}` };
  }),
);
/** A quick repeat or Don't repeat: saved at once. */
function pickRepeat(rule: Recurrence | null): void {
  emit('pick', { kind: 'repeat', rule });
  close();
}
function openCustom(): void {
  custom.value = customRepeatOf(props.repeat, from.value);
  view.value = 'custom';
  emit('customRepeat', true);
}
function closeCustom(): void {
  view.value = 'main';
  emit('customRepeat', false);
}
const customLines = computed(() => {
  if (custom.value === null) return { rule: null, next: null };
  const stored = storedDate(props.modelValue, timeZone.value);
  const summary = customSummary(
    custom.value,
    { schedule: stored.ok ? stored.value : null },
    occurrenceContext(),
    textOptions.value,
  );
  const next = summary.next === null ? null : parseDateValue(summary.next);
  const when = next === null ? null : render(scheduleText(next, null, textOptions.value));
  return {
    rule: summary.rule === null ? null : render(summary.rule),
    next:
      when === null
        ? null
        : custom.value.mode === 'afterCompletion'
          ? t('datePicker.custom.nextAfter', { date: when })
          : t('datePicker.custom.next', { date: when }),
  };
});
function saveCustom(): void {
  if (custom.value === null) return;
  const rule = ruleOf(custom.value, from.value);
  if (rule === null) return;
  emit('pick', { kind: 'repeat', rule });
  close();
}

function update(value: PickerValue): void {
  timeError.value = false;
  emit('pick', pickedDates(value));
}
function pickQuick(date: Temporal.PlainDate | null): void {
  update(withDate(props.modelValue, date));
}
function pickDate(text: string | null): void {
  update(withDate(props.modelValue, plainDateOfCalendar(text)));
  if (props.dayOnly) close();
}
function pickTime(time: Temporal.PlainTime | null): void {
  if (time !== null && props.modelValue.date === null) {
    timeError.value = true;
    emit('error', 'time-needs-date');
    return;
  }
  update(withTime(props.modelValue, time));
}
function pickDuration(duration: Temporal.Duration | null): void {
  update(withDuration(props.modelValue, duration));
}
function setCustom(): void {
  const duration = customDurationOf(amount.value, unit.value);
  durationError.value = duration === null;
  if (duration !== null) pickDuration(duration);
}
</script>

<style scoped>
.date-picker-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
/* Targets of at least 24 px (WCAG 2.2): the small choice buttons are 23 px by default. */
.date-picker :deep(.q-btn) {
  min-height: 28px;
  min-width: 28px;
}
.date-picker {
  display: flex;
  flex-direction: column;
  /* The header stays; the rest scrolls, within the window. */
  max-height: calc(100vh - 32px);
  min-height: 0;
  flex: 0 1 auto;
  min-width: 260px;
  max-width: 100vw;
}
.quick {
  min-height: 36px;
}
/* One width, or the calendar, which fills it, would widen the popover; Custom may need more. */
.date-picker.popover {
  min-width: 318px;
}
.date-picker.popover.main {
  width: 318px;
}
.typed {
  flex: none;
  border-bottom: 1px solid rgba(128, 128, 128, 0.4);
}
/* Holds its line's place while empty, so nothing jumps when typing starts. */
.typed-line {
  min-height: 1.5rem;
}
.quick-icon {
  padding-right: 12px;
}
/* The row's label at the start and its value at the end, in line with the picker's other text. */
.date-picker .attribute-row {
  min-height: 36px;
  padding: 0;
}
.choice {
  font-size: 0.8125rem;
  padding: 0 10px;
}
/* The calendar fills the sheet on phones; Quasar's is 290px wide. */
.date-picker :deep(.q-date) {
  width: 100%;
}
.date-picker :deep(.q-date__view) {
  padding-top: 8px;
  padding-bottom: 8px;
}
/* Today and the repeat's next occurrence are rings around the day, not Quasar's dots. */
:deep(.q-date__event.bg-picker-today),
:deep(.q-date__event.bg-picker-next) {
  inset: 0;
  width: auto;
  height: auto;
  border-radius: 50%;
  transform: none;
  background: transparent;
}
:deep(.q-date__event.bg-picker-today) {
  border: 1px solid currentColor;
}
:deep(.q-date__event.bg-picker-next) {
  border: 1px dashed var(--q-primary);
}
:deep(.q-date__today) {
  box-shadow: none;
}
.amount {
  width: 7rem;
}
</style>

<style>
/* The popover is as tall as the window allows; the picker shrinks into it (see .date-picker). */
.q-menu.date-picker-popup {
  /* Quasar's menus stop at 65vh; the picker needs the window's height to show Time and Duration. */
  max-height: calc(100vh - 16px) !important;
  display: flex;
  flex-direction: column;
}
</style>
