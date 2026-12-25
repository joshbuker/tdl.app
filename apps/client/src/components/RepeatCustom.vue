<template>
  <!-- The Schedule picker's Custom repeat (Recurring tasks spec, part 2 of the wireframe): on a
  schedule or after each completion, every N units, the days it falls on, an optional time, and
  what completing it would do. It replaces the picker's body; on phones it is the next sheet, with
  Back. The rule itself comes from forms/repeat-picker.ts. -->
  <form class="repeat-custom q-px-md q-pb-sm" @submit.prevent="save">
    <q-btn-toggle
      :model-value="modelValue.mode"
      spread
      dense
      no-caps
      toggle-color="secondary"
      class="q-my-sm"
      :aria-label="$t('datePicker.custom.mode.label')"
      :options="modeOptions"
      @update:model-value="(mode: CustomRepeat['mode']) => set({ mode })"
    />

    <div class="row items-center no-wrap q-gutter-x-sm">
      <span v-if="modelValue.mode === 'schedule'">{{ $t('datePicker.custom.every') }}</span>
      <q-input
        :model-value="modelValue.every"
        type="number"
        dense
        outlined
        min="1"
        max="999"
        class="every"
        :aria-label="$t('datePicker.custom.every')"
        @update:model-value="(v) => set({ every: v === '' || v === null ? 0 : Number(v) })"
      />
      <q-select
        :model-value="modelValue.unit"
        dense
        outlined
        emit-value
        map-options
        options-dense
        class="unit"
        :aria-label="$t('datePicker.custom.unit')"
        :options="unitOptions"
        @update:model-value="(unit: RepeatUnit) => set({ unit })"
      />
      <span v-if="modelValue.mode === 'afterCompletion'">{{ $t('datePicker.custom.after') }}</span>
    </div>

    <template v-if="modelValue.mode === 'schedule'">
      <div
        v-if="modelValue.unit === 'week'"
        class="row items-center no-wrap q-gutter-x-xs q-mt-sm"
        role="group"
        :aria-label="$t('datePicker.custom.on')"
      >
        <span class="q-mr-xs">{{ $t('datePicker.custom.on') }}</span>
        <q-btn
          v-for="toggle in weekdays"
          :key="toggle.day"
          round
          dense
          unelevated
          size="sm"
          class="weekday"
          :outline="!modelValue.weekdays.includes(toggle.day)"
          :color="modelValue.weekdays.includes(toggle.day) ? 'secondary' : undefined"
          :label="toggle.label"
          :aria-label="toggle.name"
          :aria-pressed="modelValue.weekdays.includes(toggle.day)"
          @click="toggleWeekday(toggle.day)"
        />
      </div>

      <div
        v-if="modelValue.unit === 'month'"
        class="column q-mt-sm"
        role="radiogroup"
        :aria-label="$t('datePicker.custom.monthly')"
      >
        <div class="row items-center no-wrap">
          <q-radio
            :model-value="modelValue.monthly"
            val="day"
            dense
            :label="$t('datePicker.custom.monthDay')"
            @update:model-value="set({ monthly: 'day' })"
          />
          <q-input
            :model-value="modelValue.monthDay"
            type="number"
            dense
            outlined
            min="1"
            max="31"
            class="every q-ml-sm"
            :aria-label="$t('datePicker.custom.day')"
            @update:model-value="(v) => set({ monthly: 'day', monthDay: Number(v) })"
          />
        </div>
        <div class="text-caption text-grey-5 q-ml-lg">
          {{ $t('datePicker.custom.monthDayHint') }}
        </div>
        <q-radio
          :model-value="modelValue.monthly"
          val="last"
          dense
          class="q-mt-xs"
          :label="$t('datePicker.custom.monthLast')"
          @update:model-value="set({ monthly: 'last' })"
        />
        <div class="row items-center no-wrap q-mt-xs q-gutter-x-xs">
          <q-radio
            :model-value="modelValue.monthly"
            val="nth"
            dense
            :label="$t('datePicker.custom.monthNth')"
            @update:model-value="set({ monthly: 'nth' })"
          />
          <q-select
            :model-value="modelValue.nth"
            dense
            outlined
            emit-value
            map-options
            options-dense
            :aria-label="$t('datePicker.custom.monthNth')"
            :options="nthOptions"
            @update:model-value="(nth: Nth) => set({ monthly: 'nth', nth })"
          />
          <q-select
            :model-value="modelValue.nthWeekday"
            dense
            outlined
            emit-value
            map-options
            options-dense
            :aria-label="$t('datePicker.custom.weekday')"
            :options="weekdayOptions"
            @update:model-value="(nthWeekday: Weekday) => set({ monthly: 'nth', nthWeekday })"
          />
        </div>
      </div>

      <div v-if="modelValue.unit === 'year'" class="row items-center no-wrap q-gutter-x-xs q-mt-sm">
        <span>{{ $t('datePicker.custom.on') }}</span>
        <q-select
          :model-value="modelValue.yearMonth"
          dense
          outlined
          emit-value
          map-options
          options-dense
          :aria-label="$t('datePicker.custom.month')"
          :options="months"
          @update:model-value="(yearMonth: number) => set({ yearMonth })"
        />
        <q-input
          :model-value="modelValue.yearDay"
          type="number"
          dense
          outlined
          min="1"
          max="31"
          class="every"
          :aria-label="$t('datePicker.custom.day')"
          @update:model-value="(v) => set({ yearDay: Number(v) })"
        />
      </div>
    </template>

    <div class="row items-center no-wrap q-gutter-x-sm q-mt-sm">
      <span>{{ $t('datePicker.custom.time') }}</span>
      <q-input
        :model-value="modelValue.time ?? ''"
        type="time"
        dense
        outlined
        clearable
        class="time"
        :aria-label="$t('datePicker.custom.time')"
        @update:model-value="(v) => set({ time: v === '' || v === null ? null : String(v) })"
      />
    </div>

    <div class="summary q-mt-sm q-pa-sm" aria-live="polite">
      <template v-if="summary.rule !== null">
        <div class="text-weight-bold">{{ summary.rule }}</div>
        <div v-if="summary.next !== null">{{ summary.next }}</div>
      </template>
      <div v-else class="text-negative">{{ $t('datePicker.custom.incomplete') }}</div>
    </div>

    <div class="row justify-end q-gutter-x-sm q-mt-sm">
      <q-btn
        flat
        no-caps
        :icon="phone ? 'chevron_left' : undefined"
        :label="phone ? $t('datePicker.custom.back') : $t('datePicker.custom.cancel')"
        @click="emit('cancel')"
      />
      <q-btn
        unelevated
        no-caps
        color="secondary"
        type="submit"
        :disable="summary.rule === null"
        :label="$t('datePicker.custom.save')"
      />
    </div>
  </form>
</template>

<script setup lang="ts">
import type { Weekday } from '@tdl/domain';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  monthNames,
  weekdayToggles,
  type CustomRepeat,
  type Nth,
  type RepeatUnit,
} from '../forms/repeat-picker.ts';

const props = defineProps<{
  modelValue: CustomRepeat;
  /** The rule in words and what completing would bring, or a null rule while incomplete. */
  summary: { rule: string | null; next: string | null };
  weekStart: number;
  phone: boolean;
}>();
const emit = defineEmits<{
  'update:modelValue': [value: CustomRepeat];
  save: [];
  cancel: [];
}>();

const { t, locale } = useI18n();

function set(change: Partial<CustomRepeat>): void {
  emit('update:modelValue', { ...props.modelValue, ...change });
}
function toggleWeekday(day: Weekday): void {
  const days = props.modelValue.weekdays;
  set({ weekdays: days.includes(day) ? days.filter((d) => d !== day) : [...days, day] });
}
function save(): void {
  if (props.summary.rule !== null) emit('save');
}

const modeOptions = computed(() => [
  { value: 'schedule', label: t('datePicker.custom.mode.schedule') },
  { value: 'afterCompletion', label: t('datePicker.custom.mode.afterCompletion') },
]);
const unitOptions = computed(() =>
  (['day', 'week', 'month', 'year'] as const).map((value) => ({
    value,
    label: t(`repeat.units.${value}`),
  })),
);
const nthOptions = computed(() =>
  ([1, 2, 3, 4, -1] as const).map((value) => ({
    value,
    label: t(
      `repeat.nth.${{ 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', [-1]: 'last' }[value]}`,
    ),
  })),
);
const weekdays = computed(() => weekdayToggles(locale.value, props.weekStart));
const weekdayOptions = computed(() =>
  weekdays.value.map((toggle) => ({ value: toggle.day, label: toggle.name })),
);
const months = computed(() => monthNames(locale.value));
</script>

<style scoped>
.every {
  width: 4.5rem;
}
.unit {
  min-width: 6.5rem;
}
.time {
  /* "09:00 AM" and its clock and clear icons, on phones too. */
  width: 11rem;
}
/* Targets of at least 24 px (WCAG 2.2). Selected ones are filled with `secondary`: white text on
the dark theme's brighter `primary` is under 4.5:1 (shell/appearance.ts). */
.weekday {
  min-width: 28px;
  min-height: 28px;
}
.summary {
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.12);
  font-size: 0.8125rem;
}
</style>
