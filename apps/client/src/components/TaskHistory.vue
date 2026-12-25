<template>
  <!-- Inside task detail's Activity section, which names it. -->
  <q-list dense>
    <q-item v-for="row in rows" :key="row.entry.opId">
      <q-item-section>
        <q-item-label>{{
          row.label === null ? describe(row.entry) : $t(row.label.key, row.label.params)
        }}</q-item-label>
        <q-item-label caption>
          {{
            $t('history.madeBy', {
              who: authorLabel(row),
              when: dateTime(
                row.at.toISOString(),
                locale,
                settings.timeZone,
                hour12Of(settings.timeFormat),
              ),
            })
          }}
        </q-item-label>
      </q-item-section>
    </q-item>
  </q-list>
</template>

<script setup lang="ts">
import { todayIn } from '@tdl/domain';
import type { HistoryEntry } from '@tdl/sync';
import { watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApp, usePeople, useSettings } from '@/composables/useApp.ts';
import { dateTime } from '@/display/date-display.ts';
import { hour12Of, renderText, type DateTextOptions } from '@/display/date-text.ts';
import { historyLine } from '@/display/recurrence-text.ts';
import { HISTORY_PEOPLE_KEYS, peopleLabel } from '@/display/sharing-display.ts';
import type { HistoryRow } from '@/display/task-display.ts';

const props = defineProps<{ rows: HistoryRow[] }>();
const { t, locale } = useI18n();
const { controller } = useApp();
const person = usePeople();
const settings = useSettings();

// Authors aren't in the replica's state, so their names are asked for here.
watch(
  () => props.rows,
  (rows) => {
    const others = new Set(rows.filter((row) => !row.mine).map((row) => row.entry.authorId));
    if (others.size > 0) controller.requestPeople([...others]);
  },
  { immediate: true },
);

/** Who made the change, short on room. */
function authorLabel(row: HistoryRow): string {
  const label = peopleLabel(
    person.value(row.entry.authorId),
    row.mine,
    'short',
    HISTORY_PEOPLE_KEYS,
  );
  return 'key' in label ? t(label.key) : label.text;
}

function textOptions(): DateTextOptions {
  return {
    locale: locale.value,
    timeZone: settings.value.timeZone,
    hour12: hour12Of(settings.value.timeFormat),
    today: todayIn(settings.value.timeZone, Temporal.Now.instant()),
  };
}

/** What a history entry changed, in words. */
function describe({ change, recordType }: HistoryEntry): string {
  if ('field' in change && recordType === 'task') {
    const line = historyLine(change, textOptions());
    if (line !== null) return renderText(t, line);
  }
  if ('kind' in change) {
    switch (change.kind) {
      case 'createTask':
        return t('history.createTask');
      case 'moveTask':
        return t('history.moveTask');
      case 'createLink':
        return t('history.createLink');
      case 'removeLink':
        return t('history.removeLink');
      case 'trash':
        return t('history.trash');
      case 'restore':
        return t('history.restore');
      default:
        return t('history.other');
    }
  }
  if (recordType === 'link') return t('history.linkChanged');
  switch (change.field) {
    case 'title':
      return t('history.title', { title: typeof change.value === 'string' ? change.value : '' });
    case 'notes':
      return t('history.notes');
    case 'completedAt':
      return change.value === null ? t('history.uncompleted') : t('history.completed');
    case 'schedule':
      return change.value === null ? t('history.scheduleCleared') : t('history.schedule');
    case 'duration':
      return change.value === null ? t('history.durationCleared') : t('history.duration');
    case 'deadline':
      return change.value === null ? t('history.deadlineCleared') : t('history.deadline');
    case 'prioritizeDate':
      return change.value === null
        ? t('history.prioritizeDateCleared')
        : t('history.prioritizeDate');
    default:
      return t('history.other');
  }
}
</script>
