# Plan 4: Subtasks and the Trash

Date: 2026-12-24. Brainstormed on 2026-12-24.

Approved by the user on 2026-12-24, before reading it in full, so the builder's calls marked below are for the author to check afterwards.

## Intent

Plan 4 is the fourth plan of the [v1 build order](2026-12-15-v1-build-order-design.md) (renumbered on 2026-12-24; it was the first part of the old plan 3, Task contents). It gives tasks a checklist of subtasks, and makes deleting safe: tasks and lists go to a shared Trash for 30 days instead of disappearing. It also builds the three Dates answers given on 2026-12-24.

Recurring tasks (plan 5) uncheck subtasks, and Task history (plan 6) shows subtask, trash and restore changes, so both come after this. As with the earlier plans, the author switches from Todoist only once all of v1 is built, so plan 4 is judged by whether it's a sound base for later plans.

## Goals

- **Subtasks** as written in [Subtasks](../../features/tasks/subtasks.md) (Specified 2026-12-24): a checklist in task detail, added inline ("+ Add subtask", type, Enter, next line), checked, renamed in place, reordered by dragging or by Move up and Move down, deleted, and converted into a prerequisite task through the prefilled create dialog. Progress ("1/3") on task rows.
- **Delete a task** as written in [Delete a task](../../features/tasks/delete-task.md): deleting moves to the Trash with Undo; trashed tasks are hidden everywhere else, don't block, and count like completed ones for redundant links and loops.
- **Deleting a list** as written in [Lists](../../features/organization/lists.md): the owner only, never the default list; the list and its tasks go to the Trash together.
- **The Trash page** in full, as in the [Trash wireframe](wireframes/2026-12-15-trash.html): newest first in Today, This week, Earlier; title, list, who trashed it, days left, Restore; a trashed list as one expandable row; items the user can't restore dimmed; selecting several to restore or permanently delete; Empty Trash with its confirmation; the empty state; a trashed task opening read-only with a Restore notice.
- **Permanent deletion** by hand (with confirmation) and by the server 30 days after trashing, removing the records and their history from every device.
- **Undo** for every new change: each subtask change, deleting a task, deleting a list ([Undo](../../features/tasks/undo.md)). Restoring and permanently deleting don't need it: restoring is undone by deleting again, and permanent deletion asks for confirmation.
- **The three Dates answers** of 2026-12-24:
  - A device that doesn't know the account's time zone uses its own and shows a notice that its time zone data is out of date ([Time zone](../../features/account/time-zone.md)).
  - Today's "Show completed" adds the tasks completed today, crossed out ([Filtering and sorting](../../features/views/filtering-and-sorting.md)).
  - Today doesn't offer the "tasks scheduled later" toggle (same spec).
- The placeholders for subtasks, Trash, deleting a task and deleting a list are replaced.

## Non-goals

- **Recurring tasks** (plan 5), including unchecking subtasks at the next occurrence.
- **Task history's Activity view and its flags** (plan 6). Trash, restore and subtask changes are recorded as operations now, and the slice's history list may show them plainly, but the agreed Activity design comes in plan 6. Showing "a deleted task" in a linked task's history also comes with plan 6.
- **Changing the default list** (still an open question in Lists).
- **Undo for restoring.**

## Anti-goals

- **Losing a subtask** because two people edited the checklist at the same time.
- **A trashed item that still shows** in a view, count, search, Today, Upcoming or next-up calculation.
- **Anyone deleting what their role doesn't allow**, checked by the server, not only hidden in the app.
- **A purge that leaves history or records behind** on some device, or that reveals to someone who lost access whether a task was deleted.
- **Subtask or Trash logic in Vue components.**

## Constraints

- From the screen map: Vue and Quasar, WCAG 2.2 AA, translations from day one, offline first, business logic out of components.
- The protocol changes freely until v1: development databases are reset, and nothing is migrated.
- Subtask titles, order and checked state are task content that end-to-end encryption will hide from the server later ([End-to-end encryption](../../design-decisions/end-to-end-encryption.md)). Being in the Trash and when it was trashed are not: the server needs them to check permissions and to purge.
- New dependencies go through the dependency-safety rules ([Dependency safety](../../design-decisions/dependency-safety.md)) and the library-evaluation steps in CLAUDE.md.
- Permissions as in [Sharing](../../features/app/sharing.md): deleting tasks needs owner or a list editor grant (an editor of a single task can't delete it); deleting a list needs the owner.

## Approaches

Chosen by the author on 2026-12-24, one choice per question:

1. **How being in the Trash is stored:**
   - **Trash and Restore as metadata changes** (chosen), like `createTask` and `moveTask`: the server reads them, checks the role, and records when the item was trashed, which drives the 30-day purge. Keeps working when content is encrypted in v2.
   - A `trashedAt` content field: simpler, but the server couldn't check who may trash, and couldn't see what to purge once content is encrypted.
2. **Permanent deletion:**
   - **A queued "delete permanently" metadata change** (chosen): goes through the outbox and the same permission checks, so it works offline. The server answers it by sending `forget` to everyone who could see the record, as it does when access is lost.
   - A direct server request: online only, and a second path to maintain.
3. **Subtask order:**
   - **A position key on each subtask** (chosen; fractional indexing, as Figma and Linear use, with the `fractional-indexing` library, chosen by the author on 2026-12-24; see [Fractional indexing](../../design-decisions/fractional-indexing.md)): each subtask stores a short sortable string, and moving one gives it a new key between its neighbours', so only that subtask changes. Concurrent moves of different subtasks both survive; the same subtask moved twice keeps the later move; equal keys are ordered by subtask ID.
   - One ordered list of IDs on the task: two people adding at once would overwrite each other, which the spec rules out.

Subtasks being records of their own is fixed by the spec, so it wasn't a choice.

## Design

### Subtasks in sync and the domain

- A new record type, `subtask`. A metadata change `createSubtask { taskId }` creates one; `removeSubtask` deletes it from current state, keeping its operations in history (as `removeLink` does). Content fields: `title`, `position` (the fractional key) and `checked` (boolean).
- The server authorizes subtask changes as edits to the parent task (`can(..., 'edit', taskId)`), and a subtask is visible exactly when its task is: visibility changes (`grant`, `revokeGrant`, `moveTask`) and `forget` carry a task's subtasks with it. A task's history includes its subtasks' operations.
- Subtasks of a trashed task are hidden with it, and permanently deleting the task forgets them.
- Domain functions (framework-independent, unit-tested): ordering subtasks (by position, then ID), the key for a new last subtask and for a move to an index (including Move up and Move down), title validation (trimmed, not empty, the task title's length limit), and progress (`checked` of `total`).
- **Convert to task** opens the create dialog prefilled with the subtask's title and the original task's list, tags (none until plan 7) and dates. Saving creates the task, links it as a prerequisite of the original, and removes the subtask, all as one held change with one Undo.

### Subtasks on screen

- Task detail's Subtasks section, as in the [desktop](wireframes/2026-12-14-task-detail-b1-v4.html) and [phone](wireframes/2026-12-14-task-detail-phone.html) wireframes: "Subtasks · 1 of 3 done" and "+ Add subtask" ("+ Add" on phones). Each row has a drag handle (desktop), a checkbox, the title (edited in place; Enter or leaving saves) and a ⋮ menu (Convert to task, Move up, Move down, Delete). Checked subtasks stay in place, crossed out ([Edit a task](../../features/tasks/edit-task.md)). On phones, a long press starts a drag.
- "+ Add subtask" opens an empty line at the end; Enter saves it and opens another; leaving an empty line adds nothing.
- People who can't edit the task see the list without checkboxes they can use, the add button, handles or menus.
- Task rows on every list-style page show "1/3" with a checklist icon when the task has subtasks.

### The Trash in sync and the domain

- Metadata changes on `task` and `list` records: `trash`, `restore` and `deletePermanently`. Who trashed the item is the `trash` operation's author, and when is that operation's clock time (its HLC wall clock), on the server and on every device alike, so every device shows the same "who" and "days left" and the purge agrees with them (changed while planning, 2026-12-24: devices don't see the server's acceptance time).
- **Permissions:** `trash` and `deletePermanently` on a task need the right to delete it (owner, or a list editor grant); on a list, the owner. `restore` needs the same right as trashing. A task in a trashed list counts as trashed without its own `trash` change. Restoring one of its tasks means restoring the list (the client sends `restore` for the list), so only the owner can do it, as Lists says. A task trashed on its own before its list keeps its own state when the list is restored.
- **Permanent deletion** removes the record, its subtasks and its links from current state everywhere, and deletes the record's own operations and its subtasks' operations on the server and on every device. **Links' operations are kept** on the server and on devices that can still see the other end, so the surviving task's history keeps them, as [Delete a task](../../features/tasks/delete-task.md) says (plan 6 shows "a deleted task" in place of the title). This differs from the `forget` sent for lost access, which today drops a task's links' operations too (`forgetOps` in `packages/sync/src/store.ts`): permanent deletion needs its own feed entry, or a flag on `forget`, that drops the record and its subtasks, removes its links from current state, and keeps the links' operations. Rebuilding history for someone who later gains access to the surviving task (`historyOf` and `linksTouching` in `apps/server/src/sync/visibility.ts`) must still include those link operations. Later changes to a permanently deleted record get `not-found` and go to the "couldn't sync" view, as the spec says.
- **Tasks in a trashed list** (builder's call, 2026-12-24, from the wireframe and Lists): they can't be permanently deleted one by one, only restored (which restores the list). Permanently deleting a trashed list (by hand, Empty Trash or the purge) deletes every task in it, including ones someone else trashed on their own before the list, since the list's owner owns them all. In the Trash page and Empty Trash's count, a trashed list is one item; its tasks rows have Restore only, and can't be selected.
- **The 30-day purge** is a server job that permanently deletes items trashed more than 30 days ago, run at start-up and then periodically (the builder picks the interval; hourly is enough). It goes through the same path as a by-hand `deletePermanently`.
- **Empty Trash** sends `deletePermanently` for each item the user trashed themselves. Items others trashed stay.
- **Edits to a trashed task** that arrive from an offline device are applied, and the task stays in the Trash (builder's call, 2026-12-24: the spec only covers permanently deleted tasks).
- **Graph rules:** the domain treats a trashed task as completed for blocking, next up, redundant links and loops, and also for implied deadlines and prioritize dates: a trashed task passes nothing down to its prerequisites (builder's call, 2026-12-24, consistent with "counts like a completed one"). Links to trashed tasks still count in the cycle check.
- **Hidden everywhere:** one domain predicate decides whether a task is trashed (its own state, or its list's), and every view, count, search index, Today, Upcoming and next-up calculation filters through it.

### The Trash on screen

- The Trash page replaces its placeholder, as in the [Trash wireframe](wireframes/2026-12-15-trash.html), desktop and phone, with the agreed groups, rows, selection, Restore, Delete permanently, Empty Trash and empty state. Deleting by hand (selected items, or Empty Trash) asks for confirmation, saying how many items and, for Empty Trash, that items others trashed stay.
- "Delete" in task detail's ⋯ menu (task rows have no menu yet, so deleting from a row waits for one; changed while planning, 2026-12-24), and "Delete" in a list's menu (owner only; refused with the reason for the default list), replace their placeholders. Each is held with an Undo notice.
- Opening a trashed task (from the Trash or a link) shows task detail read-only, with a notice: in the Trash, days left, Restore.
- Trash and Settings stay where the sidebar and Browse already list them.

### The Dates answers

- **Unknown account zone:** where settings fall back to UTC today, fall back to the device's own zone instead (UTC only if that can't be detected either), and show a notice, once per session until dismissed, that this device's time zone data is out of date. The account's zone is never changed by this.
- **Today's Completed toggle:** with it on, Today adds tasks completed today in the account's zone, crossed out, after the open ones.
- **Today's scheduled-later toggle:** not offered on Today. The setting stays per preset, so other presets keep it.

### Testing

- One failing acceptance test per scenario in Subtasks, Delete a task, Lists' deletion scenarios, and the new Time zone and Filtering and sorting scenarios, named after the scenario. Headless scenarios (sync, permissions, purge, offline edits to a deleted task) drive `Replica`s against a real server, as earlier plans did; the rest go through Playwright, desktop and phone sizes.
- Unit tests for the domain functions above, including fractional keys under concurrent moves and the trashed predicate in every calculation that uses it.
- Screenshots of task detail with subtasks and the Trash page compared with the wireframes, desktop and phone, before calling it done.
- The specs move to Implemented when their scenarios pass.

## Left to the builder

- The purge job's interval, and how the server tests it without waiting 30 days.
- Where trash state lives in the device store and server schema.
- Task order within the plan, provided each task ends with the app working.
- Moving a piece to a neighbouring plan if it turns out to fit better there, saying why.
