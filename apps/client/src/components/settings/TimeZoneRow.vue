<template>
  <SettingRow
    mode="account"
    field="timeZone"
    :label="$t('settings.language.timeZone')"
    :note="$t('settings.language.timeZoneNote')"
    :format="formatZone"
    :stacked="$q.screen.lt.sm"
  >
    <template #default="{ value, save }">
      <!-- Search by city, region or ID; on a phone the field sits under the label and the list opens as a dialog. The field shows the city and offset; the list, the full name. -->
      <q-select
        ref="select"
        class="zone"
        :class="{ 'zone--phone': $q.screen.lt.sm }"
        dense
        options-dense
        outlined
        use-input
        fill-input
        hide-selected
        input-debounce="0"
        emit-value
        map-options
        option-value="id"
        option-label="short"
        :behavior="$q.screen.lt.sm ? 'dialog' : 'menu'"
        :aria-label="$t('settings.language.timeZone')"
        :options="items"
        :model-value="value"
        @filter="(query: string, update: (fn: () => void) => void) => filter(value, query, update)"
        @click.capture="openFromInput"
        @update:model-value="save"
      >
        <template #option="{ opt, itemProps }">
          <q-item v-bind="itemProps">
            <q-item-section>
              <q-item-label>{{ opt.label }}</q-item-label>
            </q-item-section>
            <q-item-section side>{{
              $t('settings.language.utcOffset', { offset: opt.offset })
            }}</q-item-section>
          </q-item>
        </template>
        <template #no-option>
          <q-item>
            <q-item-section class="text-grey">{{ $t('settings.language.noZones') }}</q-item-section>
          </q-item>
        </template>
      </q-select>
    </template>
  </SettingRow>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { computed, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import SettingRow from '@/components/settings/SettingRow.vue';
import {
  filterZones,
  shortLabel,
  withZone,
  zoneOptions,
  type ZoneOption,
} from '@/display/time-zones.ts';

// The account's time zone. It is the account's alone, so both Settings modes show the account's
// value and write to the account (the row says it can't differ per device).
const { locale } = useI18n();
const now = Temporal.Now.instant();

const all = (current: string): ZoneOption[] =>
  withZone(zoneOptions(locale.value, now), current, locale.value, now);

const shown = ref<ZoneOption[]>([]);
const select = useTemplateRef('select');
const items = computed(() => shown.value.map((o) => ({ ...o, short: shortLabel(o) })));
const $q = useQuasar();

// In a dialog select Quasar stops a click on the closed field's input, so a click that reaches it
// (a tap, or a screen reader activating the combobox) wouldn't open the list. Open it here; a
// menu select (from the sm breakpoint up) opens itself.
function openFromInput(event: MouseEvent): void {
  if ($q.screen.lt.sm && event.target instanceof HTMLInputElement) select.value?.showPopup();
}

function filter(current: string, query: string, update: (fn: () => void) => void): void {
  update(() => {
    shown.value = filterZones(all(current), query);
  });
}

const formatZone = (zone: string): string => zone;
</script>

<style scoped>
.zone {
  width: 260px;
  max-width: 100%;
}

.zone--phone {
  width: 100%;
}

/* In a dialog select Quasar makes the closed field's input ignore the pointer (the field around it
   handles the tap), so the input, which carries the combobox role and name, couldn't be clicked
   or targeted by assistive technology. Let it receive the pointer, and open the list from its
   click ourselves (Quasar stops that click before the field sees it; see openFromInput). */
.zone :deep(.q-field__input.no-pointer-events) {
  pointer-events: auto !important;
}
</style>
