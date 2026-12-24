import type { DateValue } from '@tdl/domain';
import {
  durationText,
  fullDateText,
  relativeDay,
  scheduleText,
  type DateTextOptions,
  type Text,
} from './date-text.ts';
import type { TaskRow } from './task-display.ts';

// The date lines under a task's title on a list page, as i18n keys and `Intl` text.

export interface RowDateLines {
  /** When it's planned: "Today 15:00 to 17:00", or the date of a missed plan. */
  schedule: Text | null;
  /** A date-only plan's duration ("2 days"), which has no end time to show it by. */
  duration: Text | null;
  deadline: {
    /** An i18n key taking `{when}`: Deadline, Overdue, and either "implied". */
    labelKey: string;
    when: Text;
    overdue: boolean;
  } | null;
}

function deadlineKey({ implied, overdue }: { implied: boolean; overdue: boolean }): string {
  if (overdue) return implied ? 'list.overdueImplied' : 'list.overdue';
  return implied ? 'list.deadlineImplied' : 'list.deadline';
}

/** What a row says about its dates. */
export function rowDateLines(row: TaskRow, o: DateTextOptions): RowDateLines {
  const { schedule, deadline } = row;
  return {
    schedule: schedule === null ? null : scheduleText(schedule.value, schedule.duration, o),
    duration:
      schedule?.value.kind === 'date' && schedule.duration !== null
        ? durationText(schedule.duration)
        : null,
    deadline:
      deadline === null
        ? null
        : {
            labelKey: deadlineKey(deadline),
            when: scheduleText(deadline.value, null, o) as Text,
            overdue: deadline.overdue,
          },
  };
}

/** A day heading on Upcoming: "Tomorrow", with the whole date for screen readers. */
export function dayHeading(
  date: Temporal.PlainDate,
  o: DateTextOptions,
): { label: Text; full: string } {
  const value: DateValue = { kind: 'date', date };
  return { label: relativeDay(date, o), full: fullDateText(value, o) };
}
