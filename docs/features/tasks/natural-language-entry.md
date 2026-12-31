# Natural-language entry

Status: Specified
Release: v1
Related: [Create a task](create-task.md), [Schedule](../scheduling/schedule.md), [Deadlines](../scheduling/deadlines.md), [Recurring tasks](../scheduling/recurring-tasks.md), [Reminders](../scheduling/reminders.md)

## Summary

The user can type details in plain language instead of using pickers, both in a task's title ("Call plumber tomorrow at 3pm #Home @phone") and in any date field ("every Monday at 9", "in 2 weeks").

## Design intent

Modeled on Todoist's quick add, so capture stays a single line of typing. #3 had pending tests for natural-language recurrence that were never implemented. Parsed parts are highlighted as the user types, so it's clear what will be pulled out of the title before the task is saved.

## Rules

- When creating a task or editing its title, these are recognized in the title and removed from it:
  - dates, times and durations, which set the [Schedule](../scheduling/schedule.md);
  - recurrence (e.g. "every Monday"), which sets [Recurring tasks](../scheduling/recurring-tasks.md);
  - a list, written `#List`;
  - tags, written `@tag`;
  - a deadline, written `{date}`;
  - reminders, written `!time`;
  - a priority, written `p1` to `p4` (see [Priority](../organization/priority.md)) (v2).
- When editing a title, only what is newly typed is recognized. Words that were already in the title stay as they are, so correcting "Raed" in "Raed Tomorrow and Tomorrow" doesn't schedule it (decided 2026-12-30).
- A date counts in a title when a date field would accept the same words, "sat" and "sun" included. A false match is dismissed with a click (decided 2026-12-30).
- When a title has several separate dates, the last one is used and the others stay in the title. Dismissing it doesn't put another in its place (decided 2026-12-30).
- List and tag names can contain spaces. A menu of matching names opens while typing after `#` or `@`, and picking one fills it in. Without picking, the longest existing name that fits the text is used: "#Home Garage" is the list "Home Garage" if there is one, else "Home". If several have that name, the user picks from the menu; nothing is guessed (see [IDs, not titles](../../design-decisions/ids-not-titles.md); decided 2026-12-30).
- The symbols above (`#`, `@`, `{}`, `!`) are placeholders, to be finalized during implementation.
- Recognized parts are highlighted while typing, before the task is saved.
- Every date field (schedule, deadline, prioritize date, reminders) accepts the same natural-language dates when edited. Only the schedule accepts a recurrence (see [Recurring tasks](../scheduling/recurring-tasks.md)).
- Text that isn't recognized stays in the title.
- A `#List` or `@tag` that doesn't exist is offered as a suggestion to create it. It is only created if the user chooses that; otherwise it stays in the title.
- Clicking a highlighted part dismisses it, leaving that text in the title as typed.
- Parsing supports English.
- Parsing supports Japanese and other languages (v2).

## Scenarios

### Parse a new task's title

- Given the user has a list "Home" and a tag "phone"
- When the user creates "Call plumber tomorrow at 3pm #Home @phone"
- Then the task is titled "Call plumber", scheduled for tomorrow at 15:00, in "Home", tagged "phone"

### Recurrence in a new task's title

- When the user creates a task titled "Water plants every Monday at 9am"
- Then the task is titled "Water plants" and recurs every Monday at 09:00

### Recurring date in a date field

- Given a task "Water plants"
- When the user types "every Monday at 9am" into its schedule
- Then it recurs every Monday at 09:00

### New list needs confirmation

- Given the user has no list "Garage"
- When the user types "Sweep floor #Garage"
- Then creating the list "Garage" is offered
- And the list is created only if the user chooses it

### Dismiss a recognized part

- When the user types "Read Tomorrow and Tomorrow" and clicks the highlighted "Tomorrow"
- Then the task is titled "Read Tomorrow and Tomorrow" with no schedule

### The last date in a title counts

- When the user creates "Send Monday report tomorrow"
- Then the task is titled "Send Monday report" and scheduled for tomorrow

### The longest matching name is used

- Given the user has the lists "Home" and "Home Garage"
- When the user creates "Sweep floor #Home Garage today" without picking from the menu
- Then the task is titled "Sweep floor", scheduled for today, in "Home Garage"

### Lists with the same title are picked from the menu

- Given the user has two lists "Home"
- When the user types "Sweep floor #Home" without picking from the menu
- Then neither list is chosen, and both are offered

### Type a date while editing a title

- Given a task "Call plumber"
- When the user changes its title to "Call plumber tomorrow"
- Then the task is titled "Call plumber" and scheduled for tomorrow

### Words already in a title are left alone

- Given a task titled "Raed Tomorrow and Tomorrow" with no schedule
- When the user corrects "Raed" to "Read"
- Then the task is titled "Read Tomorrow and Tomorrow" with no schedule

### Deadline in the title

- When the user creates "File taxes {April 15}"
- Then the task is titled "File taxes" with a deadline of April 15

### Priority in the title (v2)

- When the user creates "Call plumber p1"
- Then the task is titled "Call plumber" with priority p1
