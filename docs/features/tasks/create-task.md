# Create a task

Status: Implemented
Release: v1
Related: [Search tasks](search-tasks.md), [Natural-language entry](natural-language-entry.md), [Lists](../organization/lists.md)

## Summary

The user creates a task by giving it a title, and optionally notes and a list.

## Design intent

Capture should be fast and low-friction, so details can be filled in later. One create dialog serves both a very quick jot and more detailed capture, such as breaking a task down or typing up a meeting, as in Todoist. It also opens from outside the app (see [Quick add from outside the app](quick-add.md)). Every attempt checked for possible duplicates as the title was typed (Slipstream: "Ensure new task is not dupe"), so the user can open an existing task instead of creating a second copy.

Titles don't have to be unique. #1 and #2 enforced unique titles, but legitimate duplicates exist (the same chore in two projects, sliced tasks, recurring tasks). Showing possible matches while typing catches accidental duplicates without forbidding intended ones.

## Rules

- A title is required, and is at most 500 characters. Leading and trailing whitespace is stripped.
- Characters that can't be stored are removed from all text the user enters, such as titles, notes and filters, without a message: NUL characters, and halves of characters such as emoji that were cut in two. They can't be seen, and mostly come from pasting.
- If no list is given, the task goes into the user's default list.
- While the title is typed, matching existing tasks are shown, and choosing one opens it instead of creating a new task. Completed tasks are included after incomplete ones, marked as completed. Trashed tasks are not included.
- Titles do not have to be unique.
- New tasks are incomplete.
- The dialog opens as one empty box: the title, in a larger font, above a line and the description (notes) in a smaller one, as in Todoist. Enter adds the task; Tab or Shift+Enter moves to the description.
- Once the user types, chips show the list, dates, tags and other details picked out of the title (see [Natural-language entry](natural-language-entry.md)), and can be set by tapping too. Matching existing tasks are listed below them.
- The title takes a schedule or a recurrence, a deadline, a prioritize date, a list (`#List`) and tags (`@tag`). They leave the title when the task is added, and matching tasks are looked up by what is left. If nothing is left, the user is told a title is required.
- A chip whose value was typed in the title has a ✕, which keeps those words in the title as text: the chip then shows what was picked before, if anything. The ✕ on a tag that was picked takes the tag off. After a ✕ that keeps words, the title has focus.
- The chips are in this order: the list, the schedule, the tags, the prioritize date once it's set, and the deadline.
- On wide screens, chips that don't fit wrap onto another line, so all of them can be seen and pressed before the task is added. On phones, where the keyboard leaves little height, they stay on one line that scrolls sideways, without a scrollbar, and fades out at an edge with more chips beyond it. A mouse wheel scrolls that line too.
- While a list or tag is typed after `#` or `@`, a menu offers the matching ones, and last to create it. It shows in place of the matching tasks.
- A list or tag created from the title is made together with the task, and one Undo takes back both.
- If the task can't be added, the title comes back as it was typed, with what was recognized or kept as text in it.
- On phones the dialog is a sheet docked above the keyboard, with the page dimmed above it. Under the title and description is one line: a ⋯ menu on the left for less common details, the main fields (dates, list, tags, deadline, and priority (v2)) scrolling sideways in the middle, and an up-arrow save button on the right. Recognised words in the title sit in filled, slightly rounded cells, with a gap between them, so they are easy to tell apart and to press ([wireframe](../../superpowers/specs/wireframes/2026-12-30-recognized-words-cells.html)). A long title wraps to at most three lines, then scrolls. Matching existing tasks are shown in the dimmed space above the sheet, at most three, with a count of the rest.
- Adding a prerequisite or postrequisite from a task opens the same dialog, already linked to that task and set to its list. There, choosing a matching task links it instead of opening it (see [Link tasks](../dependencies/link-tasks.md)).
- After creating a task, the create dialog either stays open and cleared for the next task, or closes, depending on the user's setting. The default is to stay open. The same holds after linking a match from task detail (see [Link tasks](../dependencies/link-tasks.md)).

## Scenarios

### Create a task with a title

- When the user creates a task titled "Buy milk"
- Then "Buy milk" appears in their default list

### Create a task in the selected list

- Given the user is viewing the list "Groceries"
- When the user creates a task titled "Buy milk"
- Then "Buy milk" is in "Groceries"

### Open a possible duplicate instead

- Given a task "Buy milk" exists
- When the user starts creating a task and types "milk"
- Then "Buy milk" is suggested
- And choosing it opens "Buy milk" without creating a new task

### Duplicate titles are allowed

- Given a task "Call mom" exists
- When the user creates another task titled "Call mom" without choosing the suggestion
- Then there are two tasks titled "Call mom"

### Rapid entry

- Given the setting to keep the create dialog open is on
- When the user creates "Buy milk"
- Then the dialog stays open with an empty title, ready for the next task

### Title is required

- When the user tries to create a task with a blank title
- Then no task is created and the user is told a title is required

### Title is too long

- When the user tries to create a task with a title of 501 characters
- Then no task is created and the user is told a title can be at most 500 characters

### Surrounding whitespace is stripped

- When the user creates a task titled "  Buy milk  "
- Then the task is titled "Buy milk"

### Close after creating

- Given the setting to keep the create dialog open is off
- When the user creates "Buy milk"
- Then the dialog closes

### Chips wrap on wide screens

- Given "alice" is on a wide screen
- When she types a title with more details than fit on one line of chips
- Then every chip is in sight, on more than one line

### Chips fade out on phones

- Given "alice" is on a phone
- When she types a title with more details than fit on one line of chips
- Then the chips stay on one line without a scrollbar, fading out at the right edge
- And scrolled to its end, the line fades out at the left edge instead

### Completed tasks are suggested too

- Given a completed task "Clean gutters"
- When the user starts creating a task and types "gutters"
- Then "Clean gutters" is suggested, marked as completed
