# Undo

Status: Implemented
Release: v1
Related: [Undo over confirmation](../../design-decisions/undo-over-confirmation.md), [Complete a task](complete-task.md), [Delete a task](delete-task.md), [Edit a task](edit-task.md), [Task history](task-history.md), [Personalization](../app/personalization.md)

## Summary

After a change, a notice offers Undo. The change shows at once on this device, but is only applied and synced once the notice is gone, like Undo Send in email. Choosing Undo cancels it, so it never happens.

## Design intent

Mistaps on a phone are easy, and changes save without a Save step, so changes should be easy to take back (from a Todoist task: "undo last action" for mobile misclicks). #3 had an Undo toast for completing, written but later orphaned. Holding a change until its notice is gone (decided 2026-12-15) means an undone change never reaches the server, other devices or other people, so Undo never has to work out what someone else changed in the meantime, and it works the same for tasks, lists, tags and sharing.

## Rules

- Every reversible change the user makes shows a notice with Undo:
  - To a task: creating, editing, moving, linking, unlinking, scheduling, tagging, assigning, completing and deleting it, and changing its subtasks.
  - To lists and tags: creating, renaming, recolouring, reordering and deleting them, except a tag that tasks use: deleting that asks first and can't be undone (see [Tags](../organization/tags.md)).
  - To sharing: adding or removing a collaborator, and changing a role.
- Settings and account changes don't offer Undo: settings are just switched back, and irreversible actions ask for confirmation instead (see [Undo over confirmation](../../design-decisions/undo-over-confirmation.md)).
- The change shows on this device as soon as it's made. It's held on the device while its notice shows, for the user's notification duration (see [Personalization](../app/personalization.md)), and applied once the notice is gone: queued to sync, or, for sharing, sent to the server.
- Choosing Undo cancels everything that one action did, and nothing else. For example, completing a task together with its prerequisites is one action (see [Complete a task](complete-task.md)). The device shows things as they were, and nothing is synced or recorded in history.
- The notice also has a ✕ (Dismiss), which applies the change at once, as when the notice runs out.
- With a mouse, hovering Undo shows its shortcut.
- Other people and the user's other devices see a change only once it's applied.
- Holding and undoing work offline: an applied change waits in the outbox as usual.
- Only one change is held at a time: a new action applies the held one at once, and its notice replaces the old one.
- A rename is one change: a task's or list's title saves when the user presses Enter or leaves the box, and is held with an Undo notice like any other change (decided 2026-12-23).
- Typing in notes shows no Undo notice and isn't held: notes save as they're typed, the text box's own undo (Ctrl+Z) works while editing, and history covers it afterwards.
- Closing the app while a change is held warns that it hasn't been applied yet, where the platform allows (closing a browser tab or the desktop window). If the app closes anyway, or is closed in a way that can't be warned about (e.g. swiped away on a phone), the held change is kept on the device and applied the next time the app opens.
- A shortcut undoes the most recent change while its notice is showing (see [Keyboard shortcuts](../app/keyboard-shortcuts.md)).

## Scenarios

### Undo an edit

- When the user renames "Paint fence" to "Stain fence" and chooses Undo
- Then the task is called "Paint fence" again

### Undo a link

- When the user makes "Buy paint" a prerequisite of "Paint fence" and chooses Undo
- Then the tasks are not linked

### Change applied once the notice is gone

- Given "alice" and "bob" share the list "Home"
- When "alice" renames "Paint fence" to "Stain fence"
- Then "bob" still sees "Paint fence" while her Undo notice shows
- And "bob" sees "Stain fence" once her notice is gone

### Dismissing the notice applies the change

- Given "alice" and "bob" share the list "Home"
- And "alice" renamed "Paint fence" to "Stain fence", and her Undo notice is showing
- When she dismisses the notice
- Then the notice is gone, and "bob" sees "Stain fence" without waiting for it to run out

### Undone change never syncs

- Given "alice" and "bob" share the list "Home"
- When "alice" moves "Call plumber" to another list and chooses Undo
- Then "bob" never sees the change
- And the task's history doesn't show it

### Undo a list rename

- When the user renames the list "Home" to "House" and chooses Undo
- Then the list is called "Home" again

### Undo removing a collaborator

- Given "alice" shares the list "Home" with "bob"
- When "alice" removes "bob" and chooses Undo
- Then "bob" never loses access to "Home"

### A new action applies the held one

- Given "alice" and "bob" share the list "Home"
- When "alice" completes "Buy milk", then completes "Buy eggs"
- Then "bob" sees "Buy milk" complete without waiting for the notice
- And Undo now cancels only completing "Buy eggs"

### No Undo for typing

- When the user types new notes for "Paint fence"
- Then no Undo notice is shown

### Held change kept when the app closes

- Given the user completed "Buy milk" and its Undo notice is showing
- When the app is closed without a warning
- And the user opens it again
- Then "Buy milk" is complete, and the change syncs

### Warned when closing with a held change

- Given the user completed "Buy milk" in the web app and its Undo notice is showing
- When they close the tab
- Then they are warned that a change hasn't been applied yet

### No Undo for settings

- When the user changes their theme
- Then no Undo is offered

### Undo offline

- Given the user is offline
- When they complete "Buy milk" and choose Undo
- Then "Buy milk" is incomplete, and nothing is waiting to sync

### Undo with a shortcut

- Given the Undo notice for completing "Buy milk" is showing
- When the user presses the undo shortcut
- Then "Buy milk" is incomplete again

## Open questions

None.
