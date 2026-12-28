# Subtasks

Status: Implemented
Release: v1
Related: [Link tasks](../dependencies/link-tasks.md)

## Summary

A task can have a simple checklist of subtasks.

## Design intent

From #3's schema: "Simple bullet list for a next action. Anything more complicated should be broken down as project(s)/next action(s)." Subtasks are a lightweight checklist, not a second hierarchy competing with dependencies. #3 had the data model but no working UI.

## Rules

- Subtasks are records of their own, each with a title, an order and a completed flag, so edits to different subtasks made at the same time on different devices are all kept. #3 also stored them as records.
- Subtasks cannot have links, dates or subtasks of their own.
- "+ Add subtask" in task detail opens a line in the checklist itself, not the create dialog: the user types a title and presses Enter, and a new empty line follows for the next subtask. Leaving an empty line adds nothing.
- A subtask's title is edited in place: Enter or leaving the box saves it. Titles are trimmed, and an empty title is refused (see [Strict validation](../../design-decisions/strict-validation.md)).
- Each subtask has a ⋮ menu: Convert to task, Move up, Move down, Delete. Subtasks can also be dragged into order (a handle on desktop, a long press on phones); Move up and Move down are the alternative to dragging.
- Adding, checking, renaming, moving and deleting a subtask are each one change, held with an Undo notice like any other (see [Undo](undo.md)).
- Anyone who can edit the task can change its subtasks. Those who can only view or comment see them but can't change them (see [Sharing](../app/sharing.md)).
- Subtasks go to the Trash with their task and come back with it; permanently deleting the task deletes them (see [Delete a task](delete-task.md)).
- Completing a task leaves its subtasks as they are: unchecked ones stay unchecked, so it shows what was skipped, and reopening the task shows the checklist as it was. (A recurring task unchecks them all at its next occurrence; see [Recurring tasks](../scheduling/recurring-tasks.md).)
- Task rows show subtask progress, e.g. "1/3" with a checklist icon, when the task has subtasks, on phones too. Rows of tasks without subtasks show nothing.
- A subtask can be converted into a real task. The new task's form is prefilled with the subtask's title and the original task's details (list, tags, dates and so on), which the user can edit before saving. On save, the new task becomes a prerequisite of the original, and the subtask is removed. The original's history still shows the subtask and its conversion, to those who may know of the new task (see [Task history](task-history.md)). A subtask of a [recurring task](../scheduling/recurring-tasks.md) can't be converted, because the new task couldn't be linked: it's refused with an explanation.

## Scenarios

### Check off a subtask

- Given "Pack for trip" has subtasks "Toothbrush" and "Charger"
- When the user checks "Toothbrush"
- Then "Toothbrush" is checked and "Pack for trip" is still incomplete

### Convert a subtask to a task

- Given "Pack for trip" has a subtask "Buy adapter"
- When the user converts "Buy adapter" into a task
- Then "Buy adapter" is a task and a prerequisite of "Pack for trip"
- And it is no longer a subtask

### Add subtasks in a row

- Given "Pack for trip" has no subtasks
- When the user chooses "+ Add subtask", types "Toothbrush" and presses Enter, then types "Charger" and presses Enter
- Then "Pack for trip" has subtasks "Toothbrush" then "Charger"
- And an empty line waits for the next subtask

### Completing a task leaves its subtasks alone

- Given "Pack for trip" has subtasks "Toothbrush", checked, and "Charger", unchecked
- When the user completes "Pack for trip"
- Then "Toothbrush" is still checked and "Charger" still unchecked

### Rows show subtask progress

- Given "Pack for trip" has three subtasks, one checked
- And "Buy milk" has none
- Then the row for "Pack for trip" shows "1/3"
- And the row for "Buy milk" shows no count

### Reorder subtasks

- Given "Pack for trip" has subtasks "Toothbrush" then "Charger"
- When the user moves "Charger" above "Toothbrush"
- Then the subtasks show "Charger" first

### Rename a subtask

- Given "Pack for trip" has a subtask "Charger"
- When the user changes its title to "Phone charger" and presses Enter
- Then the subtask is called "Phone charger"

### Delete a subtask

- Given "Pack for trip" has subtasks "Toothbrush" and "Charger"
- When the user deletes "Charger"
- Then "Pack for trip" has only "Toothbrush"
- And a notice offers Undo

### Reorder without dragging

- Given "Pack for trip" has subtasks "Toothbrush" then "Charger"
- When the user chooses Move up on "Charger"
- Then the subtasks show "Charger" first

### Viewers can't change subtasks

- Given "bob" can view but not edit "Pack for trip", which has a subtask "Toothbrush"
- Then "bob" sees "Toothbrush" but can't check, rename, move or delete it

### Subtasks have no links, dates or subtasks

- Given "Pack for trip" has a subtask "Toothbrush"
- Then "Toothbrush" can't be given a date, a link or a subtask of its own

### Converted subtask is prefilled

- Given "Pack for trip" is in "Travel", tagged @Errands, with a subtask "Buy adapter"
- When the user converts "Buy adapter" into a task
- Then the new task's form shows the title "Buy adapter", the list "Travel" and the tag @Errands, and can be edited before saving
