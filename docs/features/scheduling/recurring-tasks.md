# Recurring tasks

Status: Implemented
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
- Typing accepts Todoist's phrasing, so habits carry over: "every monday", "every other week", "every 3rd friday", "every last day", and "every!" for an interval after completion ("every! 2 weeks" is "2 weeks after I finish it"). "The 1st of every month" works too, and a time needs no "at" when it can't be anything else ("every friday 5pm", but not "every friday 5"). "Every night at 9" is 21:00, and at 12 it's midnight.
- A typed repeat that names no day ("every week", "every 3 months", "every year") takes its day from the task's schedule, as the Repeat menu does: on a task scheduled for Saturday, "every week" repeats every Saturday. With no schedule, it takes today's. It keeps the schedule's time too, unless a time is typed. This differs from Todoist, which always takes today's.
- A repeating task's Schedule row shows its date and its rule ("Saturday · Every Sat ↻"), and the Schedule picker's calendar outlines the next occurrence.
- A typed start is read like any typed date, as the next one to come: "every day starting dec 20", typed on December 24, starts on December 20 next year.
- A fixed schedule keeps its anchor and its time of day: "every 3 months" from January 15 stays on the 15th, and "every Monday at 9" stays at 9:00. Rescheduling one occurrence (to the 20th, or to 14:00) moves only that occurrence; the next one is back on the 15th, at 9:00. Changing the recurrence itself changes every later occurrence.
- The next occurrence counts from the occurrence the task was on, not from where it was rescheduled to: "every Monday" moved to the Friday before and completed then comes back the Monday after, not the Monday it was moved from.
- Removing a recurring task's schedule ("No date") removes its recurrence too.
- Changes made at the same time on different devices can still link a recurring task (one adds a link while another adds the recurrence). As with loops, it's allowed and flagged: the task says "This task repeats, so its links are ignored", with a way to remove the links or the recurrence, and until then its links don't block anything or count for next up. A recurrence left without a schedule the same way is ignored until the task has a date again.
- Fixed schedules, each every N of its unit: daily; weekly on chosen weekdays ("every weekday", "Monday and Thursday"); monthly on a day number, the last day, or the Nth weekday ("the 2nd Tuesday"); yearly on a date.
- An interval after completion counts from the day the task is completed, in the account's time zone, and keeps the recurrence's time of day (the schedule's time when the recurrence was set; rescheduling one occurrence doesn't change it): "4 weeks after", scheduled at 10:00 and completed on March 10, is next scheduled for April 7 at 10:00. A task with a date only stays date-only.
- A recurring task always has a schedule. Adding a recurrence to a task with none schedules it for the first occurrence that hasn't passed: the first matching day of a fixed schedule (today counts for a date-only recurrence, and for one at a time still to come), or today for an interval after completion.
- A monthly or yearly day that a month lacks (the 31st, February 29) falls on that month's last day, and returns to the chosen day in months that have it.
- Today's "Show completed" doesn't show a recurring task's completions: the task is incomplete again, so its completions are only in its history.
- Completing a recurring task brings the same task back at its next occurrence: it is marked incomplete, its schedule moves to the next occurrence, and all its subtasks are unchecked.
- On a fixed schedule, the next occurrence is the first one after both the occurrence just completed and today. Missed occurrences aren't replayed: "every Monday" completed late on a Wednesday is next due the coming Monday, and completed early on the Saturday before, the Monday after the one due.
- Only the schedule moves to the next occurrence. The deadline and prioritize date stay as they are.
- "Complete forever" (in the task's ⋯ menu) completes a recurring task without bringing it back, with Undo. History records it as completed forever. Removing the recurrence makes it an ordinary task.
- Views show a recurring task once, at its current occurrence. Later occurrences aren't projected into Upcoming or the calendar.
- Recurring tasks stay outside the dependency graph: a recurring task can't have prerequisites or postrequisites (see [Link tasks](../dependencies/link-tasks.md)). Adding a recurrence to a linked task is rejected, with an explanation, until its links are removed. Links to tasks the user can't see don't count.
- Skip and Complete forever are in task detail's ⋯ menu, and in the menu of the task's row (see [List view](../views/list-view.md)). Both offer Undo.
- A recurring task can be skipped: it moves to its next occurrence like completing it, with its subtasks unchecked, but isn't counted as completed. History records it as skipped. Deferring one occurrence is just rescheduling it.
- Relative reminders move to each new occurrence (see [Reminders](reminders.md)). This comes with Reminders, not with the first build of recurring tasks.
- Recurrence rules are stored so they can later include conditions on values sent in through the API, such as "every 6 months or 3,000 miles, whichever comes first" (v2).
- Each completion or skip also sets the task's outcome field, e.g. "last occurrence: completed, for Monday 9:00" or "skipped", so its history shows every completion and skip, including two completions of the same occurrence (see [Task history](../tasks/task-history.md)).
- Recurrence can be typed in natural language in the Schedule field or in a task's title (see [Natural-language entry](../tasks/natural-language-entry.md)), as well as set with the Repeat menu. Only the schedule can recur: typing a recurrence into the deadline or prioritize date is rejected with an explanation.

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

### Skip an occurrence

- Given "Water plants" repeats every Monday and is due today
- When the user skips it
- Then it is due next Monday
- And its history shows this occurrence as skipped, not completed

### Completed late

- Given "Take out trash" recurs every Monday and was due on Monday
- When the user completes it on Wednesday
- Then it is scheduled for the coming Monday, not the Monday just passed

### Completed early

- Given "Take out trash" recurs every Monday and is due on Monday
- When the user completes it on the Saturday before
- Then it is scheduled for the Monday after the one it was due

### Complete forever

- Given "Yoga class" recurs every Tuesday
- When the user chooses Complete forever
- Then "Yoga class" is complete and doesn't come back

### Complete forever from a row's menu

- Given "Yoga class" recurs every Tuesday, and is shown in the list
- When the user opens its menu and chooses Complete forever
- Then "Yoga class" is complete and doesn't come back, and a notice offers Undo

### Undo a recurring completion

- Given "Do laundry" recurs every Saturday, with "Wash" checked
- When the user completes it and chooses Undo
- Then "Do laundry" is scheduled for this Saturday again, and "Wash" is checked

### Recurrence in the schedule field

- When the user types "monday" into a task's schedule
- Then it is scheduled for the coming Monday and doesn't recur
- When the user types "every monday" into it instead
- Then it recurs every Monday, starting the coming Monday

### Set a recurrence without typing

- Given "Do laundry" is scheduled for Saturday
- When the user opens Repeat in its schedule picker
- Then "Every week on Saturday" is offered, and choosing it makes the task recur every Saturday

### A typed repeat without a day

- Given it is Thursday, and "Do laundry" is scheduled for Saturday
- When the user types "every week" into its schedule
- Then it recurs every Saturday, starting this Saturday

### A typed repeat keeps the time

- Given "Do laundry" is scheduled for Saturday at 9:00
- When the user types "every week" into its schedule
- Then it recurs every Saturday at 9:00

### Interval in Todoist's phrasing

- When the user types "every! 2 weeks" into a task's schedule
- Then it recurs 2 weeks after each completion

### Only the schedule recurs

- When the user types "every monday" into a task's deadline
- Then it is rejected with a message explaining that only the schedule can repeat

### The last day of short months

- Given "Pay rent" recurs on the 31st of every month and is due January 31
- When the user completes it
- Then it is scheduled for February 28, and after that for March 31

### A rescheduled occurrence keeps the anchor

- Given "Water filter" recurs every 3 months from January 15
- When the user reschedules this occurrence to January 20 and completes it
- Then it is scheduled for April 15

### Adding a recurrence sets the schedule

- Given "Stretch" has no schedule, and it is 15:00
- When the user makes it recur every day at 9:00
- Then it is scheduled for tomorrow at 09:00

### A rescheduled time comes back

- Given "Standup" recurs every Monday at 9:00
- When the user moves this Monday's occurrence to 14:00 and completes it
- Then it is scheduled for next Monday at 9:00

### Moved earlier, completed early

- Given "Take out trash" recurs every Monday
- When the user moves this Monday's occurrence to the Friday before and completes it on Friday
- Then it is scheduled for the Monday a week after the one it was moved from, not that Monday
