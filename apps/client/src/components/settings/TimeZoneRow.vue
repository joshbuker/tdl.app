<template>
  <SettingRow
    mode="account"
    field="timeZone"
    :label="$t('settings.language.timeZone')"
    :note="$t('settings.language.timeZoneNote')"
    :format="formatZone"
  >
    <template #default="{ value, save }">
      <!-- Search by city, region or ID; on a phone the list opens as a dialog. -->
      <q-select
        class="zone"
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
        option-label="label"
        :behavior="$q.screen.lt.sm ? 'dialog' : 'menu'"
        :aria-label="$t('settings.language.timeZone')"
        :options="shown"
        :model-value="value"
        @filter="(query: string, update: (fn: () => void) => void) => filter(value, query, update)"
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
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import SettingRow from '@/components/settings/SettingRow.vue';
import { filterZones, withZone, zoneOptions, type ZoneOption } from '@/display/time-zones.ts';

// The account's time zone. It is the account's alone, so both Settings modes show the account's
// value and write to the account (the row says it can't differ per device).
const { locale } = useI18n();
const now = Temporal.Now.instant();

const all = (current: string): ZoneOption[] =>
  withZone(zoneOptions(locale.value, now), current, locale.value, now);

const shown = ref<ZoneOption[]>([]);

function filter(current: string, query: string, update: (fn: () => void) => void): void {
  update(() => {
    shown.value = filterZones(all(current), query);
  });
}

const formatZone = (zone: string): string => zone;
</script>

<style scoped>
.zone {
  min-width: 220px;
}
</style>
