<template>
  <section ref="section" class="activity" :aria-label="$t('task.activity')">
    <div class="row items-center no-wrap q-mb-sm">
      <h2 class="text-overline text-grey col q-my-none">{{ $t('task.activity') }}</h2>
      <q-checkbox
        dense
        size="sm"
        class="show-changes"
        :model-value="settings.showChanges"
        :label="$t('activity.showChanges')"
        @update:model-value="setShowChanges"
      />
    </div>
    <template v-for="{ date, day, entries: made } in days" :key="date.toString()">
      <h3 class="day">{{ renderText(t, day) }}</h3>
      <!-- The role: Safari doesn't treat a list without bullets as one. -->
      <ul role="list" class="entries" :style="{ '--activity-time-width': timeWidth }">
        <ActivityEntry
          v-for="entry in made"
          :key="entry.id"
          :data-entry-id="entry.id"
          :entry="entry"
          :time="timeOf(entry, options)"
          :devices="devices"
          :open="opened.has(entry.id)"
          @toggle="toggle(entry.id)"
        />
      </ul>
    </template>
    <q-btn
      v-if="entries.length > visible.length"
      flat
      dense
      no-caps
      color="primary"
      class="q-mt-sm"
      :label="$t('activity.showOlder')"
      @click="showOlder"
    />
  </section>
</template>

<script setup lang="ts">
import { deviceInfos, type Id } from '@tdl/domain';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import ActivityEntry from '@/components/ActivityEntry.vue';
import { useApp, useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import { useNotices } from '@/composables/useNotices.ts';
import { byDay } from '@/display/activity/days.ts';
import { activityEntries } from '@/display/activity/entries.ts';
import { activityContext, countShown, peopleNamed, timeOf } from '@/display/activity/section.ts';
import { hour12Of, renderText, type DateTextOptions } from '@/display/date-text.ts';
import { changeSettings } from '@/forms/setting-changes.ts';

/** How many entries show at first, and how many more "Show older" adds. */
const PAGE = 30;

/** Task detail's Activity section: with Show changes on, the task's history, newest first. */
const props = defineProps<{ taskId: Id }>();
const { t, locale } = useI18n();
const { state, controller } = useApp();
const settings = useSettings();
const { today, timeZone } = useClock();
const notices = useNotices();

const options = computed((): DateTextOptions => ({
  locale: locale.value,
  timeZone: timeZone.value,
  hour12: hour12Of(settings.value.timeFormat),
  today: today.value,
}));
// Read from the state itself, which the controller triggers in place when the replica changes.
const entries = computed(() => {
  if (state.value.kind !== 'ready' || !settings.value.showChanges) return [];
  const { replica, me } = state.value;
  const context = activityContext(replica.state(), me.userId, options.value);
  return activityEntries(replica.history(props.taskId), context);
});
/** What the user's own devices are. */
const devices = computed(() =>
  deviceInfos(state.value.kind === 'ready' ? state.value.replica.state().settings : new Map()),
);

/** The entries shown so far: they stay while the dialog shows this task. */
const shown = ref(new Set<Id>());
const visible = computed(() =>
  entries.value.slice(0, countShown(entries.value, shown.value, PAGE)),
);
const show = (added: readonly { id: Id }[]): void => {
  for (const { id } of added) shown.value.add(id);
};
watch(visible, show, { immediate: true });
const days = computed(() => byDay(visible.value, options.value));
/** Room for the longest time, so the entries line up in either format ("14:12", "12:30 PM"). */
const timeWidth = computed(() => {
  const longest = Math.max(...visible.value.map((entry) => timeOf(entry, options.value).length));
  return `max(2.5rem, ${String(longest)}ch)`;
});

// Kept here, not in the entry: typing on past midnight moves a notes entry to another day.
const opened = ref(new Set<Id>());
function toggle(id: Id): void {
  if (!opened.value.delete(id)) opened.value.add(id);
}

// People aren't in the replica's state, so their names are asked for here.
watch(
  () => peopleNamed(entries.value).join(),
  (ids) => {
    if (ids !== '') controller.requestPeople(ids.split(','));
  },
  { immediate: true },
);

async function setShowChanges(value: boolean): Promise<void> {
  const error = await changeSettings(controller, [{ field: 'showChanges', value }]);
  if (error !== null) notices.error({ key: error });
}

const section = ref<HTMLElement | null>(null);
/** Shows the next entries, and goes to the first of them: the button moves away, or is gone. */
async function showOlder(): Promise<void> {
  const older = entries.value.slice(visible.value.length, visible.value.length + PAGE);
  const next = older[0];
  show(older);
  await nextTick();
  if (next === undefined) return;
  section.value?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(next.id)}"]`)?.focus();
}
</script>

<style scoped>
/* The wireframe's colours, and the light theme's own, each keeping 4.5:1 as text. */
.activity {
  /* Its own height in the scrolling column. */
  flex: none;
  --activity-dim: #636368;
  --activity-day: #48484a;
  --activity-box: #f5f5f7;
  --activity-box-border: #d2d2d7;
  --activity-added: #d3f2db;
  --activity-added-text: #14532d;
  --activity-removed: #ffdfe0;
  --activity-removed-text: #7a1520;
}

.body--dark .activity {
  --activity-dim: #a1a1a6;
  --activity-day: #c8c8cc;
  --activity-box: #1c1c1e;
  --activity-box-border: #3a3a3e;
  --activity-added: #16351f;
  --activity-added-text: #a5e6b4;
  --activity-removed: #43191c;
  --activity-removed-text: #ffb3b5;
}

.show-changes {
  min-height: 24px;
  color: var(--activity-dim);
  font-size: 0.75rem;
}

.day {
  margin: 0;
  padding: 14px 0 4px;
  color: var(--activity-day);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.4;
}

.day:first-of-type {
  padding-top: 4px;
}

.entries {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
