<template>
  <li class="entry row no-wrap" tabindex="-1">
    <time class="time dim" :datetime="entry.at.toISOString()">{{ time }}</time>
    <div class="body col">
      <!-- A notes entry opens to what changed; the others say it all. -->
      <component
        :is="entry.notes === null ? 'div' : 'button'"
        :type="entry.notes === null ? undefined : 'button'"
        :aria-expanded="entry.notes === null ? undefined : open ? 'true' : 'false'"
        :class="{ toggle: entry.notes !== null }"
        @click="entry.notes !== null && emit('toggle')"
      >
        <span class="line">
          <i18n-t v-if="valuesKey !== null" :keypath="valuesKey" scope="global" tag="span">
            <template #label><ActivityText :text="entry.line.label" /></template>
            <template #from>
              <span v-if="entry.line.from !== undefined" class="dim">
                <ActivityText :text="entry.line.from" />
              </span>
            </template>
            <template #arrow>
              <span aria-hidden="true">{{ $t('activity.arrow') }}</span>
              <span class="visually-hidden">{{ $t('activity.arrowSpoken') }}</span>
            </template>
            <template #to>
              <ActivityText v-if="entry.line.to !== undefined" :text="entry.line.to" />
            </template>
          </i18n-t>
          <ActivityText v-else :text="entry.line.label" />
          <q-icon
            v-if="entry.notes !== null"
            name="arrow_drop_down"
            size="1.125rem"
            class="dim chevron"
            :class="{ closed: !open }"
            aria-hidden="true"
          />
          <template v-if="entry.flag !== null">
            {{ ' ' }}<span class="flag bg-brown-9 text-amber-2">{{ $t(flagKey(entry.flag)) }}</span>
          </template>
        </span>
        <span v-if="kept !== null" class="line dim">{{ renderText(t, kept) }}</span>
        <span class="line dim">{{ renderText(t, madeBy(entry, person, devices)) }}</span>
      </component>
      <NotesChange v-if="entry.notes !== null && open" :notes="entry.notes" />
    </div>
  </li>
</template>

<script setup lang="ts">
import type { DeviceInfo, Id } from '@tdl/domain';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import ActivityText from '@/components/ActivityText.vue';
import NotesChange from '@/components/NotesChange.vue';
import { usePeople } from '@/composables/useApp.ts';
import type { ActivityEntry } from '@/display/activity/entries.ts';
import { flagKey, keptLine, lineKey, madeBy } from '@/display/activity/section.ts';
import { renderText } from '@/display/date-text.ts';

/** One change in a task's Activity. `open`: a notes entry shows what changed. */
const props = defineProps<{
  entry: ActivityEntry;
  time: string;
  devices: ReadonlyMap<Id, DeviceInfo>;
  open: boolean;
}>();
const emit = defineEmits<{ toggle: [] }>();
const { t } = useI18n();
const person = usePeople();

const valuesKey = computed(() => lineKey(props.entry.line));
const kept = computed(() => keptLine(props.entry, person.value, (text) => renderText(t, text)));
</script>

<style scoped>
.entry {
  /* Holds the visually hidden words, which would otherwise stretch the dialog. */
  position: relative;
  gap: 10px;
  padding: 6px 0;
  line-height: 1.4;
}

.time {
  flex: none;
  width: var(--activity-time-width);
  padding-top: 2px;
}

.body {
  min-width: 0;
  overflow-wrap: anywhere;
}

.line {
  display: block;
}

.dim {
  color: var(--activity-dim);
}

.time,
.line.dim {
  font-size: 0.75rem;
}

.toggle {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

/* As the task's badges look (TaskBadges), but QBadge is a live region, which would announce each flag. */
.flag {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 6px;
  font-size: 0.75rem;
  line-height: 1;
  white-space: nowrap;
}

.chevron.closed {
  transform: rotate(-90deg);
}
</style>
