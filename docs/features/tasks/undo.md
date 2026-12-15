# Undo

Status: Proposed
Release: v1
Related: [Undo over confirmation](../../design-decisions/undo-over-confirmation.md), [Complete a task](complete-task.md), [Delete a task](delete-task.md), [Edit a task](edit-task.md), [Task history](task-history.md), [Personalization](../app/personalization.md)

## Summary

After a change, a notice offers Undo. The change shows at once on this device, but is only applied and synced once the notice is gone, like Undo Send in email. Choosing Undo cancels it, so it never happens.

## Design intent

Mistaps on a phone are easy, and changes save without a Save step, so changes should be easy to take back (from a Todoist task: "undo last action" for mobile misclicks). #3 had an Undo toast for completing, written but later orphaned. Holding a change until its notice is gone (decided 2026-12-15) means an undone change never reaches the server, other devices or other people, so Undo never has to work out what someone else changed in the meantime, and it works the same for tasks, lists, tags and sharing.

## Rules

- Every reversible change the user makes shows a notice with Undo:
  - To a task: creating, editing, moving, linking, unlinking, scheduling, tagging, assigning, completing and deleting it, and changing its subtasks.
  - To lists and tags: creating, renaming, recolouring, reordering and deleting them.
  - To sharing: adding or removing a collaborator, and changing a role.
- Settings and account changes don't offer Undo: settings are just switched back, and irreversible actions ask for confirmation instead (see [Undo over confirmation](../../design-decisions/undo-over-confirmation.md)).
- The change shows on this device as soon as it's made. It's held on the device while its notice shows, for the user's notification duration (see [Personalization](../app/personalization.md)), and applied once the notice is gone: queued to sync, or, for sharing, sent to the server.
- Choosing Undo cancels everything that one action did, and nothing else. For example, completing a task together with its prerequisites is one action (see [Complete a task](complete-task.md)). The device shows things as they were, and nothing is synced or recorded in history.
- Other people and the user's other devices see a change only once it's applied.
- Holding and undoing work offline: an applied change waits in the outbox as usual.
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

### Undone change never syncs

- Given "alice" and "bob" share the list "Home"
- When "alice" changes the schedule of "Call plumber" and chooses Undo
- Then "bob" never sees the change
- And the task's history doesn't show it

### Undo a list rename

- When the user renames the list "Home" to "House" and chooses Undo
- Then the list is called "Home" again

### Undo removing a collaborator

- Given "alice" shares the list "Home" with "bob"
- When "alice" removes "bob" and chooses Undo
- Then "bob" never loses access to "Home"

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

Consequences of holding changes, decided 2026-12-15:

- **The app closes, or is killed, while a notice is showing.** Options:
  - **Apply held changes at once** when the app closes or goes to the background, as email apps still send. Safe only if the platform gives the app time to save; a browser tab or a killed app may not.
  - **Keep held changes on the device and apply them on next launch.** Nothing is lost, but other people see the change late.
  - **Drop them,** as if Undo had been chosen. Simple, but loses changes the user meant.
- **Typing in a title or notes.** Holding every edit delays what collaborators see while someone types, and a notice per keystroke is noise. Options:
  - **One notice when the field loses focus** (or after a pause in typing), holding the edit until then.
  - **No Undo notice for typing:** text saves as now, with the text box's own undo (Ctrl+Z) while editing, and history afterwards.
- **A second action while a notice is showing.** Options:
  - **The new action applies the earlier one,** so only one change is ever held and one notice shows, as in Todoist.
  - **Each action is held separately,** with notices stacking. Undo cancels the newest; a held change that a later one depends on (e.g. a new task you then link) is applied first.
