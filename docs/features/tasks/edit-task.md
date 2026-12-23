# Edit a task

Status: Specified
Release: v1
Related: [Link tasks](../dependencies/link-tasks.md)

## Summary

The user opens a task to see and change its details: title, notes, list, dates, and links.

## Design intent

The task detail view is where most editing happens, so it needs to show the task's place in the graph (its prerequisites and postrequisites) and allow moving between linked tasks without closing it. #3 saved notes automatically after a pause in typing, and #1 saved each field as it changed. All three earlier attempts showed task detail as a dialog over the current page (full screen on phones), and #3 let the user walk the chain by choosing a linked task, which swapped the dialog to it; both are kept. The labels say prerequisites and postrequisites, as #3 did, not "waiting on" or "unlocks".

## Rules

- Changes are saved without a separate Save step.
- Moving a task to another list needs edit access to both lists, and only the task's owner can move it to a list with a different owner (see [Sharing](../app/sharing.md)).
- Notes are markdown (CommonMark), shown formatted, with clickable links. They are stored as text, at most 100,000 characters.
- Every change to a task can be undone (see [Undo](undo.md)), except typing in the notes, which the text box's own undo covers while editing. The title saves when the user presses Enter or leaves the box, as one change with Undo.
- Task detail opens as a dialog over the page the user was on, full screen on phones. Closing it returns to that page as it was.
- Linked tasks are shown under the headings Prerequisites and Postrequisites, and choosing one opens it in place. A Back button returns along the path the user took, one task at a time. It works the same on every platform: it shows only once the user has moved to a linked task, and Close always closes the dialog. The address changes with the open task, so the browser's back button and links work (see [Deep links](../app/deep-links.md)).
- On phones, task detail fills the screen. The attributes are chips under the title that wrap, showing only those that are set, plus "+ Add" for the rest. Tapping a chip opens its picker in a sheet from the bottom. Empty sections stay as one-line headings with "+ Add", so the order never shifts. The comment box is pinned to the bottom of the screen. The phone's back gesture works like Back, and closes the dialog from the first task.
- Done subtasks, prerequisites and postrequisites stay listed, crossed out, as Todoist shows done subtasks.
- Each linked task has a menu with Open, Edit reason and Unlink, and the link's reason (see [Link tasks](../dependencies/link-tasks.md)) shows beneath it.
- A task with open hard prerequisites says how many, e.g. "1 open prerequisite", counting only its direct prerequisites.
- The dialog offers Copy link and Show in graph. Less common actions, such as Delete, are in a ⋯ menu.
- A task with prerequisites shows its progress: how many of its prerequisites, directly or through others, are done, and how many are next up. So a final task (e.g. "Kitchen remodel done") works as a project's progress view. Only tasks the user can see are counted (see [Sharing](../app/sharing.md)).
- Every date field is editable, grouped in one Dates section: the schedule (date, time and duration, see [Schedule](../scheduling/schedule.md)), deadline (see [Deadlines](../scheduling/deadlines.md)), prioritize date (see [Prioritize date](../scheduling/prioritize-date.md)), recurrence (see [Recurring tasks](../scheduling/recurring-tasks.md)) and reminders (see [Reminders](../scheduling/reminders.md)).
- The implied deadline is shown read-only, naming the task it comes from.
- Tapping anywhere on a date or time field opens its picker. In 12-hour format, pickers show AM and PM clearly (see [Personalization](../app/personalization.md)).

## Scenarios

### Progress of a task's prerequisites

- Given "Kitchen remodel done" has 12 prerequisites, directly or through others, and 7 of them are done
- When the user opens "Kitchen remodel done"
- Then it shows 7 of 12 done, and how many of the rest are next up

### Implied deadline is shown

- Given "A" is a prerequisite of "B", and "B" is due Friday
- When the user opens "A"
- Then "A" shows an implied deadline of Friday, from "B", which can't be edited

### Rename a task

- Given a task "Buy milk"
- When the user changes its title to "Buy oat milk"
- Then the task is shown as "Buy oat milk" everywhere

### Edit notes

- When the user types notes on a task and pauses
- Then the notes are saved

### Navigate to a linked task

- Given "A" is a prerequisite of "B" and "B" is open
- When the user chooses "A" from the prerequisites
- Then "A" is shown

### Go back along the chain

- Given "A" is a prerequisite of "B", and "B" is a prerequisite of "C"
- And "C" is open, and the user chose "B" and then "A"
- When the user chooses Back
- Then "B" is shown, and choosing Back again shows "C"

### Closing returns to the page

- Given the user opened "B" from the Today list and then chose its prerequisite "A"
- When the user closes the task detail
- Then the Today list is shown as it was

### Done linked tasks stay visible

- Given "A" and "B" are prerequisites of "C", and "A" is done
- When the user opens "C"
- Then both are listed under Prerequisites, with "A" crossed out

## Open questions

- **Formatted notes.** Notes and link reasons are shown as plain text, line breaks kept, until a markdown renderer is chosen; the options are in [Open items](../../open-items.md) ("Open questions from plan 1b"). This spec stays short of Implemented until then.
- **Android's Back.** The hardware back button closes task detail rather than going back one linked task; options in [Open items](../../open-items.md).
