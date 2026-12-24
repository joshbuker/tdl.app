<template>
  <!-- A popover on wide screens, a bottom sheet on phones. `open(target)` shows it; focus moves in
  when it opens and back to the target when it closes (Quasar's menu and dialog do both). -->
  <component
    :is="phone ? QDialog : QMenu"
    v-model="shown"
    v-bind="
      phone
        ? { position: 'bottom' }
        : { target, noParentEvent: true, anchor: 'bottom right', self: 'top right' }
    "
  >
    <q-card class="date-picker" role="dialog" :aria-label="$t(`datePicker.title.${kind}`)">
      <q-card-section class="q-pb-none">
        <div class="text-subtitle1 text-weight-bold">{{ $t(`datePicker.title.${kind}`) }}</div>
      </q-card-section>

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
            {{ dayName(choice.date) }}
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
        :events="events"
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
            @click="pickTimeText(choice)"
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
          @update:model-value="pickTimeText"
        />
        <div v-if="timeError" class="text-negative q-mt-xs" role="alert">
          {{ $t('datePicker.timeNeedsDate') }}
        </div>

        <template v-if="hasDuration">
          <div class="field q-mt-sm">{{ $t('datePicker.duration') }}</div>
          <div class="row q-gutter-xs q-mt-xs" role="group" :aria-label="$t('datePicker.duration')">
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
  calendarEvents,
  calendarLocale,
  customDuration,
  DURATION_CHOICES,
  pickerHasDuration,
  plainDateOfCalendar,
  quickChoices,
  TIME_CHOICES,
  timeChoiceText,
  uses24Hour,
  withDate,
  withDuration,
  withTime,
  type PickerKind,
  type PickerValue,
} from '../forms/date-picker.ts';
import { weekStartOf } from '../display/week-start.ts';
import { parseDuration } from '@tdl/domain';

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
const otherTime = ref(false);
const otherDuration = ref(false);
const timeError = ref(false);
const amount = ref<number | undefined>(undefined);
const unit = ref<'minutes' | 'hours' | 'days'>('minutes');
const durationError = ref(false);

/** Shows the picker next to `anchor` (a popover), or as a bottom sheet on phones. */
function open(anchor: HTMLElement): void {
  target.value = anchor;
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
const choices = computed(() => quickChoices(today.value, weekStart.value));
const events = computed(() => calendarEvents(props.otherDates));
const defaultMonth = computed(() => {
  const d = props.modelValue.date ?? today.value;
  return `${d.year}/${String(d.month).padStart(2, '0')}`;
});
const hasDuration = computed(() => pickerHasDuration(props.kind));

function quickLabel(id: 'today' | 'tomorrow' | 'weekend' | 'nextWeek' | 'none'): string {
  return id === 'none' ? t(`datePicker.none.${props.kind}`) : t(`datePicker.quick.${id}`);
}
function dayName(date: Temporal.PlainDate): string {
  return date.toLocaleString(locale.value, { weekday: 'short' });
}
function timeText(time: Temporal.PlainTime): string {
  return timeChoiceText(time.toString({ smallestUnit: 'minute' }), locale.value, hour12.value);
}
function timeIs(choice: string): boolean {
  return props.modelValue.time?.toString({ smallestUnit: 'minute' }) === choice;
}

const durationChoices = computed(() => {
  const current = props.modelValue.duration?.toString() ?? null;
  const ids =
    current !== null && !DURATION_CHOICES.includes(current)
      ? [...DURATION_CHOICES, current]
      : DURATION_CHOICES;
  return ids.flatMap((id) => {
    const duration = parseDuration(id);
    if (duration === null) return [];
    const text = durationText(duration);
    const label = 'key' in text ? t(text.key, text.params ?? {}) : text.text;
    return [{ id, duration, label, on: id === current }];
  });
});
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
function pickTimeText(text: string | null): void {
  pickTime(text === null ? null : Temporal.PlainTime.from(text));
}
function pickDuration(duration: Temporal.Duration | null): void {
  update(withDuration(props.modelValue, duration));
}
function setCustom(): void {
  const duration = amount.value === undefined ? null : customDuration(amount.value, unit.value);
  durationError.value = duration === null;
  if (duration !== null) pickDuration(duration);
}
</script>

<style scoped>
.date-picker {
  min-width: 260px;
  max-width: 100vw;
}
.quick {
  min-height: 36px;
}
.field {
  font-size: 0.8125rem;
}
.amount {
  width: 7rem;
}
</style>
