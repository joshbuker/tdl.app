# Task history

Status: Proposed
Release: v1
Related: [Offline use](../app/offline.md), [Recurring tasks](../scheduling/recurring-tasks.md), [Sharing](../app/sharing.md)

## Summary

Each task keeps a history of every change made to it: what changed, from what, to what, by whom, and when.

## Design intent

Offline sync and sharing mean several people and devices can change a task concurrently, so the history is also the record of what actually happened, including changes that were overridden or duplicated (see [Offline use](../app/offline.md)). The sync protocol already keeps the full change history, so the task history is a view of it, not a separate record.

## Rules

- Every change to a task is recorded: the field, the old and new values, who made it, on which device, and when.
- A change names the device only to the person who made it, e.g. "You · Firefox on Linux". Everyone else sees who made it, not on which device (decided 2026-12-27).
- Notes save at every pause in typing, so the saves of one writing session are shown as one entry, "Edited the notes". It opens to show what was added and removed, with the full old text available to copy. A version of the notes that was overridden always has its own entry, so it can be restored by hand (decided 2026-12-27).
- Changes to the task's links, subtasks and completion are included, and so are comments added or edited. A deleted comment shows only that it was deleted, who wrote it, who deleted it, and when (see [Comments](comments.md)).
- Changes that were overridden by a conflicting edit, or that duplicated another change, are kept and shown as such.
- Changes made concurrently on different devices or by different people are flagged (e.g. a double completion).
- Each completion of a recurring task is recorded (see [Recurring tasks](../scheduling/recurring-tasks.md)).
- Anyone who can view the task can see its history. History entries about tasks or links the user can't see are not shown (see [Sharing](../app/sharing.md)). Entries about a removed link are shown to anyone who can now see both of its tasks.
- History is never deleted while the task exists. Permanently deleting the task deletes its history.
- History feeds metrics such as cycle time (v2). Where they are shown is decided then.

## Scenarios

### See who changed a task

- Given "bob" changes the deadline of "Paint fence" from Friday to Monday
- When "alice" opens the history of "Paint fence"
- Then they see the change, that "bob" made it, and when

### Double completion

- Given "alice" and "bob" both complete "Buy milk" while offline
- When both devices sync
- Then the history of "Buy milk" shows both completions, flagged as a double completion

### Overridden edit is kept

- Given one offline device renames "Paint fence" to "Paint the fence", and later another renames it to "Stain fence"
- When both devices sync
- Then the history shows both renames, with "Paint the fence" marked as overridden

### Notes edits are grouped

- Given "alice" edits the notes of "Paint fence", pausing several times while writing
- When "alice" opens the history of "Paint fence"
- Then they see one "Edited the notes" entry for that writing session
- And opening it shows what was added and removed, and the full old text

### Overridden notes can be recovered

- Given "alice" and "bob" both edit the notes of "Paint fence" while offline, "bob" last
- When both devices sync
- Then the history shows the version "alice" wrote as its own entry, marked as overridden
- And its full text can be copied

### Devices are shown only to their owner

- Given "alice" changes the deadline of "Paint fence" in Firefox on Linux
- When "alice" and "bob" open the history of "Paint fence"
- Then "alice" sees that the change was made in Firefox on Linux
- And "bob" sees that "alice" made it, but not on which device
