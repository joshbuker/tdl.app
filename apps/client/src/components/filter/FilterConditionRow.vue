<template>
  <!-- The box takes focus when the item before it has gone: Enter does nothing there. -->
  <div class="condition" role="group" tabindex="-1" :data-key="condition.key" :aria-label="name">
    <div class="line row no-wrap items-center">
      <div class="parts col row items-center">
        <q-select
          v-bind="SELECT"
          class="part"
          data-field
          :model-value="condition.field"
          :options="fields"
          :aria-label="$t('advancedFilter.field')"
          @update:model-value="
            (field: FilterField) => emit('act', { kind: 'field', key: condition.key, field })
          "
        />
        <q-select
          v-bind="SELECT"
          class="part"
          :model-value="condition.op"
          :options="ops"
          :aria-label="$t('advancedFilter.comparison')"
          @update:model-value="(op: string) => emit('act', { kind: 'op', key: condition.key, op })"
        />
        <!-- Lists or tags: each tick counts by itself, whatever the box last showed. -->
        <q-select
          v-if="idsField !== null && value.kind === 'ids'"
          v-bind="SELECT"
          class="part value"
          multiple
          :emit-value="false"
          :map-options="false"
          option-value="key"
          option-label="title"
          :model-value="ticked"
          :options="rows"
          :display-value="shownIds"
          :aria-label="$t('advancedFilter.value')"
          :aria-describedby="describedBy"
          :aria-invalid="invalid"
          @add="({ value: row }: { value: ValueRow }) => toggle(row)"
          @remove="({ value: row }: { value: ValueRow }) => toggle(row)"
        >
          <template #option="{ opt, itemProps, selected }">
            <q-item v-bind="itemProps">
              <q-item-section side class="mark">
                <q-icon
                  :name="selected ? 'check_box' : 'check_box_outline_blank'"
                  :color="selected ? 'primary' : undefined"
                  size="20px"
                  aria-hidden="true"
                />
              </q-item-section>
              <q-item-section v-if="opt.icon !== null" side class="mark">
                <q-icon
                  :name="opt.icon.name"
                  :style="{ color: opt.icon.color }"
                  size="18px"
                  aria-hidden="true"
                />
              </q-item-section>
              <q-item-section class="title">{{ text(opt.title) }}</q-item-section>
            </q-item>
          </template>
          <template #no-option>
            <q-item>
              <q-item-section>{{ $t('advancedFilter.noTags') }}</q-item-section>
            </q-item>
          </template>
        </q-select>
        <q-input
          v-else-if="value.kind === 'text'"
          class="part value"
          dense
          outlined
          autocomplete="off"
          :maxlength="MAX_TITLE_LENGTH"
          :model-value="value.text"
          :aria-label="$t('advancedFilter.text')"
          :aria-describedby="describedBy"
          :aria-invalid="invalid"
          @update:model-value="(typed) => setValue({ kind: 'text', text: String(typed ?? '') })"
        />
        <q-input
          v-else-if="value.kind === 'length'"
          class="part value"
          dense
          outlined
          autocomplete="off"
          :model-value="shownLength"
          :placeholder="$t('advancedFilter.lengthHint')"
          :aria-label="$t('advancedFilter.length')"
          :aria-describedby="describedBy"
          :aria-invalid="invalid"
          @update:model-value="(typed) => setValue(lengthValue(String(typed ?? '')))"
        />
        <template v-else-if="value.kind === 'day'">
          <q-select
            v-bind="SELECT"
            class="part"
            :model-value="value.day"
            :options="days"
            :aria-label="$t('advancedFilter.day')"
            @update:model-value="(day: DraftDay) => setDay({ day })"
          />
          <q-input
            v-if="value.day === 'ahead' || value.day === 'ago'"
            class="part count"
            dense
            outlined
            autocomplete="off"
            inputmode="numeric"
            :model-value="value.count"
            :aria-label="$t('advancedFilter.daysCount')"
            :aria-describedby="describedBy"
            :aria-invalid="invalid"
            @update:model-value="(typed) => setDay({ count: String(typed ?? '') })"
          />
          <template v-if="value.day === 'date'">
            <q-btn
              ref="dateButton"
              outline
              no-caps
              icon="event"
              class="part date"
              aria-haspopup="dialog"
              :label="shownDate ?? $t('advancedFilter.pickDate')"
              :aria-label="
                shownDate === null ? undefined : $t('advancedFilter.date', { date: shownDate })
              "
              :aria-describedby="describedBy"
              @click="openPicker"
            />
            <DatePicker
              ref="picker"
              :kind="pickerKindOf(condition.field)"
              day-only
              :heading="$t('advancedFilter.pickDate')"
              :model-value="pickerValue"
              :other-dates="[]"
              @pick="onPick"
            />
          </template>
        </template>
      </div>
      <q-btn
        flat
        round
        dense
        size="sm"
        icon="close"
        class="remove"
        :aria-label="removeLabel"
        @click="emit('act', { kind: 'remove', key: condition.key })"
      />
    </div>
    <!-- Always there, so that what appears in it is read out. -->
    <div :id="noteId" class="note text-changed" role="status">
      <template v-if="note !== null">{{ text(note) }}</template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { MAX_TITLE_LENGTH } from '@tdl/domain';
import type { QBtn } from 'quasar';
import { computed, ref, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import DatePicker from '@/components/DatePicker.vue';
import { useApp, useDevice, useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import {
  conditionNote,
  dayItems,
  fieldItems,
  idsText,
  lengthText,
  opItems,
  valueRows,
  type ChoiceItem,
  type ValueRow,
} from '@/display/advanced-filter-display.ts';
import { renderText, shortDay } from '@/display/date-text.ts';
import type { FilterText } from '@/display/filter-display.ts';
import type { PickerResult } from '@/forms/date-picker.ts';
import {
  lengthValue,
  pickerKindOf,
  problemOf,
  toggleIds,
  type BuilderAction,
  type DraftCondition,
  type DraftDay,
  type DraftValue,
  type FilterField,
} from '@/forms/filter-builder.ts';

// One condition: its field, comparison and value, with a note while it isn't used.
const props = defineProps<{ condition: DraftCondition; name: string; removeLabel: string }>();
const emit = defineEmits<{ act: [action: BuilderAction] }>();

/** Its list is a menu on phones too: a dialog over the sheet would hide what is being built. */
const SELECT = {
  dense: true,
  outlined: true,
  optionsDense: true,
  emitValue: true,
  mapOptions: true,
  behavior: 'menu' as const,
};

const { t, locale } = useI18n();
const { state } = useApp();
const device = useDevice();
const settings = useSettings();
const { today, timeZone } = useClock();
const noteId = useId();

function text(shown: string | FilterText): string {
  if (typeof shown === 'string') return shown;
  const { key, params = {}, count } = shown;
  return count === undefined ? t(key, params) : t(key, params, count);
}
const labelled = <T extends string>(items: ChoiceItem<T>[]) =>
  items.map(({ value: item, key }) => ({ value: item, label: t(key) }));
const fields = computed(() => labelled(fieldItems()));
const ops = computed(() => labelled(opItems(props.condition.field)));
const days = computed(() => labelled(dayItems()));

const value = computed(() => props.condition.value);
function setValue(next: DraftValue): void {
  emit('act', { kind: 'value', key: props.condition.key, value: next });
}

const note = computed(() =>
  device.value === null ? null : conditionNote(props.condition, device.value),
);

/** Its box says why the condition isn't used, and that what is typed makes no sense. */
const describedBy = computed(() => (note.value === null ? undefined : noteId));
const invalid = computed(() => {
  const problem = problemOf(props.condition);
  return problem === null || problem === 'empty' ? undefined : 'true';
});

// Lists and tags.
const idsField = computed(() => {
  const { field } = props.condition;
  return field === 'list' || field === 'tags' ? field : null;
});
const rows = computed((): ValueRow[] => {
  if (idsField.value === null || value.value.kind !== 'ids') return [];
  if (state.value.kind !== 'ready' || device.value === null) return [];
  const { me } = state.value;
  return valueRows(device.value, settings.value, me, idsField.value, value.value.ids);
});
const ticked = computed(() => rows.value.filter((row) => row.ticked));
const shownIds = computed(() =>
  idsField.value === null ? '' : idsText(idsField.value, rows.value).map(text).join(', '),
);
function toggle(row: ValueRow): void {
  if (value.value.kind === 'ids')
    setValue({ kind: 'ids', ids: toggleIds(value.value.ids, row.ids) });
}

// A length: as it was typed, or as it is stored.
const shownLength = computed(() => {
  if (value.value.kind !== 'length') return '';
  const stored = lengthText(value.value.duration);
  return value.value.typed ?? (stored === null ? '' : renderText(t, stored));
});

// A day.
function setDay(change: Partial<Extract<DraftValue, { kind: 'day' }>>): void {
  if (value.value.kind === 'day') setValue({ ...value.value, ...change });
}
const date = computed(() =>
  value.value.kind === 'day' && value.value.date !== null
    ? Temporal.PlainDate.from(value.value.date)
    : null,
);
const shownDate = computed(() =>
  date.value === null
    ? null
    : shortDay(date.value, {
        locale: locale.value,
        timeZone: timeZone.value,
        hour12: undefined,
        today: today.value,
      }),
);
const pickerValue = computed(() => ({ date: date.value, time: null, duration: null }));
const dateButton = ref<QBtn | null>(null);
const picker = ref<InstanceType<typeof DatePicker> | null>(null);
function openPicker(): void {
  const anchor = dateButton.value?.$el as HTMLElement | undefined;
  if (anchor !== undefined) picker.value?.open(anchor);
}
function onPick(result: PickerResult): void {
  if (result.kind === 'dates') setDay({ date: result.value.date?.toString() ?? null });
}
</script>

<style scoped>
.condition {
  margin: 8px 0;
  border-radius: 6px;
}

.condition:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

.line {
  gap: 4px;
}

.parts {
  gap: 8px;
}

/* As wide as what it says, and no wider than the window leaves. */
.part {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
}

.value {
  flex: 1 1 140px;
}

.count {
  flex: 1 1 60px;
}

.date {
  min-height: 40px;
}

.remove {
  flex: none;
  min-width: 28px;
  min-height: 28px;
}

.part :deep(.q-field__native) {
  overflow-wrap: anywhere;
}

.mark {
  padding-right: 8px;
}

.title {
  overflow-wrap: anywhere;
}

.note:not(:empty) {
  padding-top: 2px;
}

.note {
  font-size: 0.8125rem;
}

/* On phones, on two lines: the field and the comparison, then the value. */
@media (max-width: 599.98px) {
  .part {
    flex-grow: 1;
  }

  .value {
    flex-basis: 100%;
  }
}
</style>
