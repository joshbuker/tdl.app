# Task history

Status: Implemented
Release: v1
Related: [Offline use](../app/offline.md), [Recurring tasks](../scheduling/recurring-tasks.md), [Sharing](../app/sharing.md)

## Summary

Each task keeps a history of every change made to it: what changed, from what, to what, by whom, and when.

## Design intent

Offline sync and sharing mean several people and devices can change a task concurrently, so the history is also the record of what actually happened, including changes that were overridden or duplicated (see [Offline use](../app/offline.md)). The sync protocol already keeps the full change history, so the task history is a view of it, not a separate record.

## Rules

### What is recorded and who sees it

- Every change to a task is recorded: the field, the old and new values, who made it, on which device, and when. Moving a whole list to the Trash or restoring it adds no entry to its tasks: it's a change to the list, and the history of lists isn't part of this.
- Changes to the task's tags, links, subtasks and completion are included. Each completion of a recurring task is recorded (see [Recurring tasks](../scheduling/recurring-tasks.md)).
- Comments added or edited are included too. A deleted comment shows only that it was deleted, who wrote it, who deleted it, and when (see [Comments](comments.md)). This comes with comments, in plan 18 of the [v1 build order](../../superpowers/specs/2026-12-15-v1-build-order-design.md).
- Anyone who can view the task can see its history, including while the task is in the Trash. History entries about tasks, links or tags the user can't see are not shown, and nothing says that they exist (see [Sharing](../app/sharing.md) and [Tags](../organization/tags.md)). Entries about a removed link are shown to anyone who can now see both of its tasks.
- A change names the device only to the person who made it, e.g. "You · Firefox on Linux". Everyone else sees who made it, not on which device (decided 2026-12-27). When the device isn't known, or the server made the change, your own entry says just "You".
- History is never deleted while the task exists. Permanently deleting the task deletes its history.
- History feeds metrics such as cycle time (v2). Where they are shown is decided then.

### How it reads

- History shows in the task's Activity while "Show changes" is ticked (see [Personalization](../app/personalization.md)).
- Entries are newest first, under Today, Yesterday or the date, in the account's time zone, with the time of each.
- The newest 30 entries show. "Show older" adds the next 30, and entries already shown stay when newer ones arrive.
- One user action is one entry where its parts only make sense together: completing an occurrence, setting a repeat, moving a subtask, creating a task with its fields and tags, changing several tags at once, creating a link with its kind and reason, and converting a subtask into a task.
- An entry shows the value its author was looking at and the new one. If there was none, it says what was set, and clearing a value says what was cleared. If the old value isn't on this device, only the new one shows.
- A move names both lists. A list the viewer can't see is "another list".
- A link entry reads e.g. "Added the prerequisite “Buy paint”" or "postrequisite", from this task's side, under the other task's current title. A changed reason shows the old and new ones.
- Switching a link reads "Made “Buy paint” a preferred prerequisite", or "required", or "postrequisite", named the same way.
- Tags read "Added the tag “Phone”" or "Removed the tag “Phone”", under the tag's current title. Several changed in one action are one entry naming each tag once: "Added the tags “Phone” and “Errands”", or "Changed the tags: added “Phone”, removed “Errands”".
- Deleting a tag adds "Removed the tag “Phone”: the tag was deleted" to each task that had it then. A task given the tag offline, after it was deleted elsewhere, shows only that it was added (accepted 2026-12-29). Its entries go by its last title.
- Changes to a tag itself (its title, color or icon) aren't in any task's history.
- Once the other task is permanently deleted, the entry says "a deleted task". Someone who gains access to this task after that deletion doesn't see those entries, since nothing says whether they could have seen the other task.
- A converted subtask reads "Converted the subtask “Buy brushes” to a task" to someone who can see the new task, or who has the link made with the conversion (they could see it). Anyone else reads "Removed the subtask “Buy brushes”", with no flag, and no other entry says it was kept: nothing reveals that a task was made.

### Notes

- Notes save at every pause in typing, so the saves of one writing session are shown as one entry, "Edited the notes". A session is the saves of one person on one device, each building on the one before, less than 10 minutes apart. Other changes in between don't split it. The entry sits at the time of the last save, and is flagged when that save is.
- The entry opens to show what was added and removed, word by word. If comparing takes too long, the old and new text show whole. If the old text isn't on this device, the entry says so and shows the new one.
- "Copy the old text" copies the full text from before the session. On an overridden session the button is "Copy this version", and copies the text that lost. There is no Restore button.
- A version of the notes that was overridden always has its own entry, so it can be restored by hand (decided 2026-12-27).

### Flags

- Changes that lost to a concurrent edit, or that duplicated another, are kept and flagged. Two changes are concurrent when neither was made knowing of the other, whether by two people or two devices. They concern the same thing: one field, the list a task is in, or whether it is in the Trash.
- **"Overridden":** the change lost to a concurrent one with a different value. The entry says who made the kept change and what it was: "bob's “Stain fence” was kept" for a title; "bob's schedule, Fri 11 Dec, was kept" (likewise deadline, duration and prioritize date); "bob's version was kept" for notes; "bob's move to “Garden” was kept"; otherwise "bob's change was kept". For your own kept change it starts "Your". The flag stays after later changes.
- **"Completed twice"** for completions, **"Made twice"** for anything else: concurrent changes made the same thing, and each says so. Two completions of the same occurrence of a recurring task count wherever other changes fall between them, unless the later one's author may already have seen the earlier one.
- Changes that all lost to another one show only "Overridden", even when some of them made the same thing (decided 2026-12-28).
- Adding or removing a tag is never flagged, as it can't lose anything.
- A flag that could be wrong isn't shown: there is none when a later change built on one this device doesn't have (e.g. one the server refused).
- An entry shows at most one flag, that of its main change (the completion or skip, for an occurrence).
  - Another part of the entry can show "Overridden" only when the main change has no flag and what was kept was changed on its own. So completing an occurrence while bob reschedules says "bob's schedule, Fri 11 Dec, was kept", but two completions that worked out different next dates say only "Completed twice".
  - "Completed twice" and "Made twice" show only when the other change can be seen beside it, as the main change of its own entry. So a reschedule to the date a completion worked out isn't "Made twice".
  - "Completed forever" is flagged by whether the task's completion lost or was duplicated. A later completion of one occurrence doesn't override it, since the task stays completed.
- A notes session with the same text as a save in the middle of someone else's session is "Overridden" if that session ended with other text, and has no flag if it came back to the same text.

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
