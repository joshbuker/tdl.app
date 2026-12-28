# Plan 6: Task history

Date: 2026-12-27. Brainstormed on 2026-12-27. A builder check read it before the author; calls the author didn't make are marked "builder's call".

## Intent

Plan 6 of the [v1 build order](2026-12-15-v1-build-order-design.md). Task detail's Activity section shows everything that happened to a task: what changed, from what to what, by whom and when. Offline use and sharing mean several people and devices change a task at once, so it is also the record that can be trusted afterwards: an edit that lost to another is marked and its value can be recovered by hand, and a task completed twice says so.

The slice's history list mostly says only that something changed ("Changed the deadline"), and marks no conflicts. This plan replaces it.

## Goals

- **[Task history](../../features/tasks/task-history.md)**, all its rules and scenarios except those about comments (plan 18).
- **The approved layout:** [wireframe](wireframes/2026-12-27-activity.html), desktop and phone. Grouped by day, two lines per entry.
- **Conflicts detected:** "Overridden" and "Completed twice", worked out on the device, offline included.
- **Notes edits** grouped by writing session, opening to what was added and removed, with the old text available to copy.
- **Your own devices named** on your own changes, never on anyone else's.
- **The server and the devices agree on moves:** when a task is moved twice offline, the newest move wins on both (added by the author on 2026-12-27, after the builder check found that they can disagree).
- **Plan 4's leftovers:** a converted subtask says so, and link entries name the other task, or "a deleted task".

## Non-goals

- **Comments** in Activity (plan 18). The wireframe draws them to show how they mix in.
- **A Restore button** on old values. They are restored by hand, as [Offline use](../../features/app/offline.md) says.
- **History of lists, grants or settings.** Sharing's activity is plan 17. So moving a whole list to the Trash or restoring it adds no entry to its tasks: it's a change to the list.
- **Metrics** such as cycle time, and **merging notes text**: v2.

## Anti-goals

- **A flag that is wrong.** When the app can't tell, it shows no flag.
- **Revealing that a task exists**, or which device someone used, to a person who can't see it.
- **Noise:** one user action that writes several fields showing as several entries.
- **History logic in Vue components.**

## Constraints

- Offline first, WCAG 2.2 AA, translations from day one, business logic out of components.
- The protocol changes freely until v1: development databases are reset and nothing is migrated.
- [End-to-end encryption](../../design-decisions/end-to-end-encryption.md) (v2) lists exactly what the server may see. The author added two things to it on 2026-12-27: which operations belong to one action, and which earlier move, trash or restore a new one replaced. For every other field, what replaced what is encrypted with the content.
- Any new dependency goes through [Dependency safety](../../design-decisions/dependency-safety.md).

## Approaches

Chosen by the author on 2026-12-27:

1. **Detecting concurrent edits:**
   - **Each edit names the edit it replaced** (chosen), like a Git parent commit. Works offline and on shared tasks, for one small extra field per edit.
   - Each edit records how far its device had synced: one number, but positions are counted per person, so the server would have to translate them on shared tasks.
   - Vector clocks: exact, but each edit grows with every device that has touched the task.
2. **Notes edits:** one entry per writing session with the text (chosen), over listing every save, or one entry without the text.
3. **Devices:** named only to their owner (chosen), over everyone or nobody seeing them.
4. **Layout:** a mix (chosen) of two-line entries and compact day groups.

Builder's call: **device names live in the user's private synced settings**, over asking the server's session list, which needs a connection and forgets devices that logged out.

## Design

### One user action, one ID (`packages/sync`)

- Every operation carries an `action` ID, shared by all the operations of one user action. The app already makes these IDs, to hold and undo an action as a whole, but drops them when it syncs. An edit made without one gets its own.
- History groups by it (builder's call), replacing today's guess from the same author and millisecond, which misses actions made of several steps (creating a task with dates and a link) and merges two quick subtask moves.

### Naming the replaced edit (`packages/sync`)

- A content change becomes `{ field, value, replaces }`. `replaces` is the ID of the operation that gave the field the value the author was looking at (pending, held and storing edits included), or null if nothing had set it. It is required.
- **Typing over a change that arrives meanwhile:** the notes box, the title field and open date pickers keep what the user is typing when someone else's edit comes in. So an editor notes which operation it started from, and its save replaces that one, not the unseen edit. The unseen edit is then Overridden, as it should be. Later saves of the same typing replace the editor's own previous save. Once the editor shows the incoming value, it starts from that. Edits made in one tap use the current operation.
- `moveTask`, `trash` and `restore` carry `replaces` too. A task's moves form one chain, starting at null for the list it was created in. `trash` and `restore` share one chain.
- The server checks only the shape of `replaces` and `action`, and stores them. It never uses them to accept, refuse or merge. Merging stays newest-wins by clock.
- **Folding a duplicate link** gives edits new IDs. The first re-issued edit of each field has `replaces: null`, since its author hadn't seen the other link's values. Later ones, including edits still held, point to the new IDs.
- Server-made content operations fill it in the same way.

### Moves on the server (`apps/server`)

- Today devices apply moves in clock order, but the server sets the task's list in arrival order. If the older of two offline moves arrives last, the server authorizes and routes the task by a list the devices don't show it in.
- The server keeps the clock of the operation that last set each task's list (its creation or a move), as it already does for trash marks. A move with an older clock is accepted and stored, so it shows in history as Overridden, but changes neither the task's list nor who can see it. It goes to the people who can see the task now.
- What a move is allowed to do is checked as today, against the task's current list.

### Working out flags (`packages/sync`, pure functions)

For each field of a record, order its operations by clock. The latest is **current**. The **winning line** is the current operation and the chain of operations it replaced.

An operation X that is not current and that no operation replaced lost to a concurrent edit. The operation **kept** over it is the earliest one on the winning line that is later than X.

- **Different values:** X is **Overridden**, naming who made the kept edit and its value.
- **Same value:** both X and the kept operation are marked **Completed twice** for completions, and **Made twice** otherwise. Values are compared by meaning: any two completion times are both "completed", and two outcomes match when their result and occurrence match, whatever their time. Each marked operation names all those it was matched with.
- **Recurring outcomes are matched by occurrence first.** Two completions of the same occurrence, neither made with knowledge of the other, are both **Completed twice**, wherever they sit in the order. The later one counts as made without knowledge of the earlier one only if the edit it replaced is older than the earlier one, or it replaced none. If it replaced a newer edit, its author may have seen the earlier one too, so the two aren't matched. Outcomes matched by occurrence aren't also Overridden. So when alice completes Monday and Tuesday offline and bob completes Monday, both Monday completions are marked. If bob completes Tuesday offline as well, after alice's edits, the Tuesdays aren't matched, since his replaced his own Monday, which is newer than alice's Tuesday: alice's Tuesday is Overridden by bob's Monday.
- **Can't tell:** if any later operation of the field replaced one this device doesn't hold (e.g. the server refused it), X gets no flag.

Examples, which become unit tests:

| What happened | Result |
| --- | --- |
| alice and bob rename offline, bob last | alice's is Overridden |
| alice renames twice offline, bob renames last | only alice's second is Overridden |
| someone renames again after both synced | alice's stays Overridden, naming bob's as kept |
| both complete offline | both say Completed twice |
| alice completes and marks incomplete offline, bob completes last | alice's "Marked incomplete" is Overridden |
| both complete the same occurrence of a recurring task | both say Completed twice |
| the phone completes Monday and Tuesday offline, the laptop completes Monday last, then the phone, synced, completes Tuesday again | both Mondays say Completed twice; the phone's first Tuesday is Overridden by the laptop's Monday; its second has no flag |
| one completes an occurrence, the other skips it, later | the completion is Overridden |
| one person's phone and laptop, both offline | the same rules apply |

### Turning operations into entries

A framework-independent module turns a task's operations into display entries, newest first by clock. It builds on today's `historyOf`, `historyRows` and `subtaskHistoryLabels`.

- **One user action, one entry,** where its parts only make sense together: completing an occurrence, setting a repeat, moving a subtask, creating a task with its fields, creating a link with its kind and reason, and converting a subtask (which absorbs the prerequisite link it adds to this task).
- **Each entry shows at most one flag.** The main change's flag wins (the outcome, for completing an occurrence). Only if it has none can an absorbed change's Overridden show, and only when the edit kept over it was made on its own, not as part of a completion or a repeat. So completing an occurrence while bob reschedules says "bob's schedule, Fri 11 Dec, was kept", but two completions that worked out different next dates say only "Completed twice". Absorbed "Made twice" flags, and flags on unchecked subtasks and neighbours' positions, never show.
  - **Completing forever** takes its flag, and what was kept, from its `completedAt`, since that is what ends the task. If alice completes forever and bob later completes one occurrence, the task stays completed forever, so alice's entry has no flag.
  - **"Completed twice" and "Made twice"** show on a main change only if the other change is also the main one of its entry (for completing forever, its `completedAt`). So a reschedule to the same date that a completion worked out isn't "Made twice". When the change matches several others, one of them being a main one is enough.
  - **Notes:** a save in the middle of a writing session isn't an entry of its own. If the last save of alice's session has the same text as one bob went on from, hers is Overridden by bob's version, not "Made twice", since bob's session ended with another text. If it came back to the same text in the end, nothing was lost, and hers has no flag.
- **Old and new values:** the old value is that of the replaced operation, i.e. what the author saw. With none, the entry says what was set ("Set the deadline: Mon 14 Dec"); cleared fields say what was cleared. If the replaced operation isn't on this device, only the new value shows. Dates and times follow the viewer's time zone and format.
- **Moves** name both lists. A list the viewer can't see is "another list".
- **Links** say "Added the prerequisite “Buy paint”" or "postrequisite", from this task's side, under the other task's current title.
  - If the other task was permanently deleted, "a deleted task". A device can tell: losing access to a task drops its links' operations, while permanent deletion keeps them.
  - Someone who gains access after the other task was permanently deleted doesn't see those entries. Nothing says whether they could have seen that task, so showing them could reveal it. This settles plan 4's open item and needs no server change.
- **Converted subtasks:** converting writes a content field `convertedTo` (the new task's ID) on the subtask just before removing it, in the same action. History shows one entry, "Converted the subtask “Buy brushes” to a task". It says so only to someone who can see the new task, or who has the link made in the same action (they could see the task, e.g. before it was permanently deleted). Anyone else sees "Removed the subtask “Buy brushes”", with no flag, as removals never have one, and no other entry says it was kept: nothing reveals that a task was made.

### Notes

- Saves have an action ID each. They belong to one session when they have the same author and device, each replaced the one before, and less than 10 minutes passed between them (builder's call). Other changes in between don't split a session.
- A session sits at the time of its last save. It is flagged when its last save is.
- Opened, it compares the text before the session with the text after it, by words, with removed and added text marked. **Copy the old text** copies the full text from before the session. On an overridden session it is **Copy this version**, and copies the text that lost.
- The comparison runs only when an entry is opened. Notes can be 100,000 characters, so opening must not freeze the page: if the comparison takes too long, show the old and new text whole instead.
- Whether the comparison is our own code or a library is decided in the plan, with the comparison table `CLAUDE.md` asks for, and shown to the author.

### Device names

- An operation's clock value already ends in its device's ID. Each device writes one settings field, `device.<device ID>`, holding what it is (web, Android or desktop app, with browser and system), not a finished sentence, so the name can be translated. It reuses `deviceDescription`.
- It is written after the device's first sync, and again if the description changes. It is an account-only setting with no override.
- Your own entries show it ("You · Firefox on Linux"). With no name known, or for changes the server made, just "You". Other people's entries never show a device.
- Settings sync only to their owner, so collaborators never receive the name. They do receive the device ID inside the clock value, as today, which is random and says nothing about the device.

### The Activity section (`apps/client`)

- Follows the wireframe. Day headings: Today, Yesterday, then the date, in the account's time zone. The time sits on the left. The first line is the change and any flag, the second is who and which device. An overridden entry has the explanation between them.
- **Show changes** is a checkbox in the heading, as in the task detail wireframe. It is a synced setting, off by default (builder's call, following the wireframe). While off, no history is worked out. Until comments exist, the section is then just its heading.
- The newest 30 entries show, with "Show older" for the next 30 (builder's call).
- History is worked out only for the open task.
- Accessibility: day headings are headings; a notes entry is a button that says whether it is open; flags are words, not only colour; removed and added text is announced as such, not only coloured; copying is confirmed by a notice.
- Someone with view access sees the same Activity as an editor. A task in the Trash shows it too.

## Testing

- An acceptance test per scenario in the spec, named after it. The conflict scenarios use two devices offline.
- Unit tests for the flag rules (the table above, plus refused and missing operations, several occurrences completed offline, and a next date that differs), typing over an incoming edit, the link folding, and entries: folding, sessions, links, conversion, moves to hidden lists.
- Server tests for two offline moves arriving in either order: same list on the server and every device, and the same people can see the task.
- The conformance suite covers `action` and `replaces` on every operation that carries them.
- Tests that a collaborator's device never receives a device name, and that a purged or hidden task's title never shows.
- Screenshots of the built section beside the wireframe, desktop and phone, before it's called done.

## Left to the builder

- Module and type names, and where the per-field "current operation" is kept.
- Exact wording of entries the wireframe doesn't show, in its style.
- The time limit for comparing notes.

## Docs to update with the build

[Task history](../../features/tasks/task-history.md) (flag, link and conversion rules, then its status), [Personalization](../../features/app/personalization.md) (Show changes), [Synced settings](../../design-decisions/synced-settings.md) (device names), [Offline use](../../features/app/offline.md) (a scenario for two offline moves), the [sync protocol design](2026-11-11-sync-protocol-design.md), and the plan 4 follow-up in [Open items](../../open-items.md).
