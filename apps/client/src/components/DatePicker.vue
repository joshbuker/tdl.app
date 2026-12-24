<template>
  <!-- A popover on wide screens, a bottom sheet on phones. `open(target)` shows it; focus moves in
  when it opens and back to the target when it closes (Quasar's menu and dialog do both). -->
  <component
    :is="phone ? QDialog : QMenu"
    class="date-picker-popup"
    v-model="shown"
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
    <q-card class="date-picker">
      <q-card-section class="q-pb-none">
        <div class="text-subtitle1 text-weight-bold">{{ $t(`datePicker.title.${kind}`) }}</div>
      </q-card-section>

      <div class="date-picker-body scroll">
        <q-list dense role="group" :aria-label="$t(`datePicker.title.${kind}`)">
          <q-item
            v-for="choice in choices"
            :key="choice.id"
            v-close-popup
            clickable
            class="quick"
            @click="pickQuick(choice.date)"
          >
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
          :locale="calendarNames"
          :first-day-of-week="weekStart % 7"
          :events="marks.events"
          :event-color="marks.colorOf"
          :default-year-month="defaultMonth"
          :aria-label="$t('datePicker.month')"
          @update:model-value="pickDate"
        />

        <div class="q-px-md q-pb-sm">
          <div class="row items-center justify-between field">
            <span>{{ $t('datePicker.time') }}</span>
            <q-btn
              v-if="modelValue.time !== null"
              flat
              dense
              no-caps
              icon-right="close"
              :label="timeText(modelValue.time)"
              :aria-label="$t('datePicker.clearTime')"
              @click="pickTime(null)"
            />
          </div>
          <div class="row q-gutter-xs q-mt-xs" role="group" :aria-label="$t('datePicker.time')">
            <q-btn
              v-for="choice in TIME_CHOICES"
              :key="choice"
              dense
              no-caps
              rounded
              size="sm"
              :outline="!timeIs(choice)"
              :color="timeIs(choice) ? 'primary' : undefined"
              :aria-pressed="timeIs(choice)"
              :label="timeChoiceText(choice, locale, hour12)"
              @click="pickTime(timeOfText(choice))"
            />
            <q-btn
              dense
              no-caps
              rounded
              size="sm"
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

          <template v-if="hasDuration">
            <div class="field q-mt-sm">{{ $t('datePicker.duration') }}</div>
            <div
              class="row q-gutter-xs q-mt-xs"
              role="group"
              :aria-label="$t('datePicker.duration')"
            >
              <q-btn
                v-for="choice in durationChoices"
                :key="choice.id"
                dense
                no-caps
                rounded
                size="sm"
                :outline="!choice.on"
                :color="choice.on ? 'primary' : undefined"
                :aria-pressed="choice.on"
                :label="choice.label"
                @click="pickDuration(choice.on ? null : choice.duration)"
              />
              <q-btn
                dense
                no-caps
                rounded
                size="sm"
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
                toggle-color="primary"
                :aria-label="$t('datePicker.unit.label')"
                :options="unitOptions"
              />
              <q-btn dense no-caps color="primary" type="submit" :label="$t('datePicker.set')" />
            </form>
          </template>
        </div>
      </div>

      <q-card-actions v-if="phone" align="right">
        <q-btn v-close-popup flat no-caps :label="$t('datePicker.close')" />
      </q-card-actions>
    </q-card>
  </component>
</template>

<script setup lang="ts">
import { durationText, hour12Of } from '../display/date-text.ts';
import { QDialog, QMenu, useQuasar } from 'quasar';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSettings } from '../composables/useApp.ts';
import { useClock } from '../composables/useClock.ts';
import {
  calendarDay,
  calendarMarks,
  calendarLocale,
  customDurationOf,
  dayLabel,
  defaultMonthText,
  durationChoicesFor,
  pickerHasDuration,
  plainDateOfCalendar,
  quickChoices,
  TIME_CHOICES,
  timeOfText,
  timeChoiceText,
  uses24Hour,
  withDate,
  withDuration,
  withTime,
  type PickerKind,
  type QuickChoice,
  type PickerValue,
} from '../forms/date-picker.ts';
import { weekStartOf } from '../display/week-start.ts';

const props = defineProps<{
  kind: PickerKind;
  modelValue: PickerValue;
  otherDates: { date: Temporal.PlainDate; kind: PickerKind }[];
}>();
const emit = defineEmits<{
  'update:modelValue': [value: PickerValue];
  error: ['time-needs-date'];
}>();

const $q = useQuasar();
const { t, locale: localeRef } = useI18n();
const locale = computed(() => localeRef.value);
const settings = useSettings();
const { today } = useClock();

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

/** Shows the picker next to `anchor` (a popover), or as a bottom sheet on phones. */
function open(anchor: HTMLElement): void {
  target.value = anchor;
  offset.value = [0, anchor.getBoundingClientRect().top - 8];
  timeError.value = false;
  shown.value = true;
}
function close(): void {
  shown.value = false;
}
defineExpose({ open, close });

const weekStart = computed(() => weekStartOf(settings.value.weekStart, locale.value));
const hour12 = computed(() => hour12Of(settings.value.timeFormat));
const format24h = computed(() => uses24Hour(hour12.value, locale.value));
const calendarNames = computed(() => calendarLocale(locale.value));
const choices = computed(() => quickChoices(today.value, weekStart.value, props.kind));
const marks = computed(() => calendarMarks(today.value, props.otherDates));
const defaultMonth = computed(() => defaultMonthText(props.modelValue.date ?? today.value));
const title = computed(() => t(`datePicker.title.${props.kind}`));
const hasDuration = computed(() => pickerHasDuration(props.kind));

function quickLabel(id: QuickChoice['id']): string {
  return id === 'none' ? t(`datePicker.none.${props.kind}`) : t(`datePicker.quick.${id}`);
}
function timeText(time: Temporal.PlainTime): string {
  return timeChoiceText(time.toString({ smallestUnit: 'minute' }), locale.value, hour12.value);
}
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

function update(value: PickerValue): void {
  timeError.value = false;
  emit('update:modelValue', value);
}
function pickQuick(date: Temporal.PlainDate | null): void {
  update(withDate(props.modelValue, date));
}
function pickDate(text: string | null): void {
  update(withDate(props.modelValue, plainDateOfCalendar(text)));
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
.field {
  font-size: 0.8125rem;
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
