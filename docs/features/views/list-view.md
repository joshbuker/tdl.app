# List view

Status: Implemented
Release: v1
Related: [Filtering and sorting](filtering-and-sorting.md), [Next up](../dependencies/next-up.md), [Tree view](tree-view.md)

## Summary

A plain list of tasks for the current filter and sort, with a checkbox to complete each.

## Design intent

The default view in every attempt. #3 showed each task's count of incomplete postrequisites as a priority hint, highlighted when unusually high.

## Rules

- Each row shows the title, whether it has notes, how many tasks it blocks in total, its schedule and deadline (including an implied deadline), its tags, and its list when the tasks shown span several. A task the user may edit has a checkbox to complete it (see [Complete a task](../tasks/complete-task.md)).
- Completing from the list works without opening the task.
- Notes show as an icon, and the tasks it blocks as an arrow with their number, both after the title. A task that blocks nothing, or is completed, shows no number. Wireframe: [rows](../../superpowers/specs/wireframes/2026-12-31-tree-and-list-rows.html).
- Each row has a menu: Open and Delete, and for a recurring task Skip and Complete forever (see [Recurring tasks](../scheduling/recurring-tasks.md)). It holds only what the user may do. A ⋮ button opens it, except on phones, where a long press does, to leave the width to titles (in a desktop window as narrow as a phone, a right click does too); apart from Open, everything in it is in task detail's ⋯ menu too (decided 2026-12-31). A title's link can't be dragged, here or on Tree, as a long press would start that on Android.

## Scenarios

### Complete from the list

- Given "Buy milk" is shown in the list
- When the user checks it
- Then "Buy milk" is completed

### Delete from a row's menu

- Given "Buy milk" is shown in the list
- When the user opens its menu and chooses Delete
- Then "Buy milk" is in the Trash, and a notice offers Undo

### Skip from a row's menu

- Given "Water plants" repeats every day and is scheduled for today
- When the user opens its menu and chooses Skip
- Then "Water plants" is scheduled for tomorrow, and isn't counted as completed

### A long press opens the menu on phones

- Given "Buy milk" is shown in the list on a phone
- When the user presses and holds it
- Then its menu opens, and the task doesn't

### Empty state

- Given no tasks match the current filter
- Then an empty message is shown

### Row details

- Given "Paint fence" has notes, is in "House", is tagged @Weekend, is scheduled for Saturday with a deadline on Sunday, and blocks 2 tasks in total
- Then its row shows that it has notes, "House", @Weekend, Saturday, Sunday and 2
