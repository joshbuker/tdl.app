# Recurring tasks

Status: Proposed
Release: v1
Related: [Schedule](schedule.md), [Subtasks](../tasks/subtasks.md)

## Summary

A task can repeat, Todoist style. When completed, it comes back at its next occurrence with its subtasks unchecked.

## Design intent

Never built, but planned repeatedly. #3 had pending tests: "should allow setting a recurring task with NLP", "should properly increment a recurring task marked complete", and setting recurrence from the title or due date, at a specific time of day. Slipstream planned "permanent loops": cyclic chains (A, B, C, D, then A again) where completing one flags the next.

#3 also had routines: named sets of tasks the user could reset together. Merging routines, recurring tasks and permanent loops into one feature was explored and found too complicated. A recurring task with a checklist of [Subtasks](../tasks/subtasks.md) covers the common case (e.g. doing laundry), so routines and loops are not planned.

## Rules

- A task can recur on a fixed schedule ("every Monday at 9", "the 1st of every month") or at an interval after completion ("2 weeks after I finish it").
- Recurrence is part of the schedule, as in Todoist: one Schedule field takes a one-off date ("monday") or a recurrence ("every monday"), typed in natural language (see [Natural-language entry](../tasks/natural-language-entry.md)). There is no separate Repeat field. The schedule shows the recurrence, e.g. "Every Mon 9:00 ↻".
- The Schedule picker also has a Repeat menu, for setting a recurrence without typing: quick choices worded from the schedule's date ("Every week on Saturday", "Every month on the 26th"), and Custom.
- Typing accepts Todoist's phrasing, so habits carry over: "every monday", "every other week", "every 3rd friday", "every last day", and "every!" for an interval after completion ("every! 2 weeks" is "2 weeks after I finish it").
- A fixed schedule keeps its anchor: "every 3 months" from January 15 stays on the 15th. Rescheduling one occurrence (e.g. to the 20th) moves only that occurrence; the next one is back on the 15th.
- Fixed schedules, each every N of its unit: daily; weekly on chosen weekdays ("every weekday", "Monday and Thursday"); monthly on a day number, the last day, or the Nth weekday ("the 2nd Tuesday"); yearly on a date.
- An interval after completion counts from the day the task is completed, in the account's time zone, and keeps the schedule's time of day: "4 weeks after", scheduled at 10:00 and completed on March 10, is next scheduled for April 7 at 10:00. A task with a date only stays date-only.
- A recurring task always has a schedule. Adding a recurrence to a task with none schedules it for the first occurrence that hasn't passed: the first matching day of a fixed schedule (today counts for a date-only recurrence, and for one at a time still to come), or today for an interval after completion.
- A monthly or yearly day that a month lacks (the 31st, February 29) falls on that month's last day, and returns to the chosen day in months that have it.
- Today's "Show completed" doesn't show a recurring task's completions: the task is incomplete again, so its completions are only in its history.
- Completing a recurring task brings the same task back at its next occurrence: it is marked incomplete, its schedule moves to the next occurrence, and all its subtasks are unchecked.
- On a fixed schedule, the next occurrence is the first one after both the occurrence just completed and today. Missed occurrences aren't replayed: "every Monday" completed late on a Wednesday is next due the coming Monday, and completed early on the Saturday before, the Monday after the one due.
- Only the schedule moves to the next occurrence. The deadline and prioritize date stay as they are.
- "Complete forever" (in the task's ⋯ menu) completes a recurring task without bringing it back, with Undo. Removing the recurrence makes it an ordinary task.
- Views show a recurring task once, at its current occurrence. Later occurrences aren't projected into Upcoming or the calendar.
- Recurring tasks stay outside the dependency graph: a recurring task can't have prerequisites or postrequisites (see [Link tasks](../dependencies/link-tasks.md)). Adding a recurrence to a linked task is rejected, with an explanation, until its links are removed.
- Skip and Complete forever are in task detail's ⋯ menu, and join the task row menu when rows get one. Both offer Undo.
- A recurring task can be skipped: it moves to its next occurrence like completing it, with its subtasks unchecked, but isn't counted as completed. History records it as skipped. Deferring one occurrence is just rescheduling it.
- Relative reminders move to each new occurrence (see [Reminders](reminders.md)).
- Recurrence rules are stored so they can later include conditions on values sent in through the API, such as "every 6 months or 3,000 miles, whichever comes first" (v2).
- Each completion or skip also sets the task's outcome field, e.g. "last occurrence: completed, for Monday 9:00" or "skipped", so its history shows every completion and skip, including two completions of the same occurrence (see [Task history](../tasks/task-history.md)).
- Recurrence can be typed in natural language in the Schedule field, and later in a new task's title (see [Natural-language entry](../tasks/natural-language-entry.md)), as well as set with the Repeat menu. Only the schedule can recur: typing a recurrence into the deadline or prioritize date is rejected with an explanation.

## Scenarios

### Fixed schedule

- Given "Take out trash" recurs every Monday
- When the user completes it on Monday
- Then it is scheduled for the following Monday

### Interval after completion

- Given "Get a haircut" recurs 4 weeks after completion
- When the user completes it on March 10
- Then it is scheduled for April 7

### Subtasks reset

- Given "Do laundry" recurs every Saturday, with subtasks "Wash" and "Fold"
- When the user checks both subtasks and completes "Do laundry"
- Then "Do laundry" is scheduled for the following Saturday, and "Wash" and "Fold" are unchecked

### Recurring tasks can't be linked

- Given "Take out trash" recurs every Monday
- When the user tries to make it a prerequisite of "Clean garage"
- Then the link is rejected with a message explaining that recurring tasks can't be linked

### Natural-language entry

- When the user creates a task titled "Water plants every Monday at 9am"
- Then the task is titled "Water plants" and recurs every Monday at 09:00

### Skip an occurrence

- Given "Water plants" repeats every Monday and is due today
- When the user skips it
- Then it is due next Monday
- And its history shows this occurrence as skipped, not completed
