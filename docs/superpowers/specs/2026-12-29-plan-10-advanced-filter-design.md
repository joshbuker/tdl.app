# Plan 10: Advanced filter and saved presets

Date: 2026-12-29. The author answered the six open questions on 2026-12-29 and chose to have it built before reading this document, on a branch that isn't merged until they have looked. Calls the author didn't make are marked "builder's call".

## Intent

Plan 10 of the [v1 build order](2026-12-15-v1-build-order-design.md). Quick filters answer simple questions in a tap. The advanced filter answers the ones they can't ("in Home, and either due today or tagged @Phone"), and saved presets keep any answer worth asking for again.

## Goals

- **The advanced filter** of [Filtering and sorting](../../features/views/filtering-and-sorting.md): conditions on every field a task has, in groups that match all or any, on every preset.
- **Saved presets:** any filters and sorts kept under a name, beside the built-in presets; renamed, reordered, changed and deleted; and built from nothing with the advanced filter.
- **One filter to read:** quick filters or the advanced filter, never both.
- **More nesting later** needs one number changed, not a new format (the author, 2026-12-29: "fairly likely").

## Non-goals

- Assignee and participant (plan 18), priority levels and statuses (v2).
- Conditions on subtasks, links and comments. "Next up" covers being blocked (builder's call).
- Sharing a saved preset, copying its link ([Deep links](../../features/app/deep-links.md)), or giving it a colour or icon.
- Dragging conditions to reorder them: their order doesn't change what matches.

## Anti-goals

- **A filter that changes form by itself.**
- **A condition that silently does nothing.** One that isn't finished, or names only lists or tags that are gone, says so.
- **Losing a saved preset's changes, or saving them unasked.**

## Approaches

**Where a saved preset is stored**

1. **In the user's synced settings** (chosen, builder's call): private to the user, offline, merged field by field, and validated by the server already. The view of a preset (`preset.<PresetId>.<property>`) works for it unchanged.
2. A record type of its own, as tags are: needs rules for access, visibility and deletion on the server for something nobody else ever sees.

**What a saved preset is**

1. **The preset it was made from, plus a saved view that is its default** (chosen, builder's call). Quick filters, sorts, "Changed" and Reset then work as on any preset, and Reset goes back to what was saved.
2. A fixed filter with quick filters on top of it: two filters to read at once.

**When the builder's changes apply**

1. **At once, as every other menu does** (chosen, builder's call).
2. With an Apply button: one more step, and the page behind can't be watched while building.

## Design

### The filter (`packages/domain`)

`PresetView` gains `filterAdvanced`: `null` (off), or a group.

- **A group** is `{ match: 'all' | 'any', items }`, each item a condition or a group. The filter itself is the outermost group.
- **Depth:** the builder offers two levels of groups inside the outermost one (`OFFERED_GROUP_DEPTH = 2`). What is stored is accepted to 10 levels and 200 conditions, and read, shown and edited at any depth. More levels later means changing the one number.
- **It is stored whole,** as sorts are: of two devices changing it offline, the newest wins (builder's call: merging two trees could give a filter nobody wrote).

| Field | Comparisons |
| --- | --- |
| List | is any of, is none of |
| Tags | any of, all of, none of, has no tags, has tags |
| Title | contains, doesn't contain, is, is not |
| Notes | contains, doesn't contain, is empty, is not empty |
| Deadline or implied | overdue, today or overdue, next 7 days or overdue, and the comparisons of a date |
| Own deadline, Schedule, Prioritize date | those of a date |
| Date added, Date completed | those of a date; empty and not empty only for Date completed |
| Duration | at most, at least, is empty, is not empty |
| Next up, High priority, Repeats | yes, no |

- **A date's comparisons:** is, is not, before, after, on or before, on or after, is empty, is not empty. They go by whole days in the account's time zone.
- **A day** is a date, or a number of days from today, before or after (today is 0), worked out each time, so "in the next 3 days" stays true tomorrow.
- **Text** ignores case and how letters were composed, as tag titles do. **Tags** match by title.
- **A negative matches tasks without the value:** "is not", "doesn't contain" and "none of" are true of an empty field, as in Airtable. Before, after, at most and at least are not (builder's call).
- **Next up: yes** is what the quick filter does: it hides blocked tasks, so completed ones, where shown, pass.
- **What doesn't count:** a condition whose lists or tags are all gone, and a group with nothing in it that counts. They are skipped, not failed, as quick filters are. Gone IDs beside others in a condition are left out of it too.
- **"Show completed" and "Tasks scheduled later" always apply** besides it, and it only narrows the preset.

### From quick filters

- Opening the builder shows the quick filters that are on as its conditions: All or Any becomes the outermost group's, and exactly the same tasks match. Next up always applies as a quick filter, so under Any the others go into an "any" group beside it.
- **They change over at the first change,** not on opening, so that opening it to look changes nothing (builder's call). The filter is written first, then the quick filters are turned off, Next up included.
- A change that leaves nothing finished to store, such as adding an empty condition, doesn't change them over. Lists and tags that are gone aren't carried into the conditions.
- While it is on, stored quick filters are ignored, Next up included, and the palette's commands for blocked tasks aren't offered.
- **Removing it** (the chip's ✕, or its last condition) leaves every quick filter off. On Today that means blocked tasks show, and Reset hides them again.

### New tasks

They take the list and tags every match must have: from the outermost group and any groups inside it that must match, meaning groups under All, or a group with one item. "List is any of" gives one only when it names one; tags give all of "all of", or the one of "any of". Two conditions asking for different lists give the first.

### Saved presets (`packages/domain`)

- **IDs** are `saved-<id>`, valid wherever a preset is: addresses, the phone's tabs, what the app opens on.
- **Stored** in the account's settings, never a device's own: `saved.<id>.title`, `saved.<id>.base` (a preset that isn't a saved one), `saved.<id>.view` (every property of a view) and `saved.<id>.deleted`; the order in `savedOrder`, as `listOrder`. A new one is added at the end of `savedOrder`, so they stay in the order they were made until the user moves one. Deleting is a field of its own, so that a rename made offline can't bring one back.
- **It is there** when its title and base are valid and it isn't deleted. A property of its view that is missing or invalid is the base's default.
- **Its default view is the saved one.** `presetView`, `isChanged`, Reset and the dot all go by it. Lists and tags are compared as sets: ticking the same ones in another order is no change.
- **What it matches** is what its base matches: Today's rules for one made on Today, Upcoming's days for one made there. Made on another saved preset, it takes that one's base.
- **If its base was a list or tag that is gone,** its page says so, and it can still be deleted. A tab or the start setting that names it opens Inbox. A list or tag in its filter is skipped as above.

### The builder (`apps/client`)

See [the wireframe](wireframes/2026-12-29-advanced-filter.html).

- **Opened** from "+ Filter", whose menu ends with "Advanced filter…" and which now always shows; from the chip while it is on; and from the palette.
- **The row** while it is on: one chip, "Filter: 3 conditions" with its ✕, then "Changed · Reset · Save".
- **Wide:** a popover at the chip. **Phones:** a sheet as tall as the window allows, each condition on two lines.
- **A group:** "All of these" or "Any of these", its items, "+ Condition", and "+ Group" while there is a level left. Nested groups are boxed and indented, with a ✕ that removes the group and what it holds.
- **A condition:** its field, comparison and value, then ✕. Changing the field starts the comparison and value over; changing the comparison keeps the value where it still fits.
- **While it is open** the row keeps the advanced filter's chip, whatever is stored ("Filter: no conditions yet"), so the popover's place stays.
- **Another device's change** to the same filter shows in the open builder at once, unless it holds unfinished conditions or text not stored yet: then it stays as it is, and its next change wins.
- **Unfinished conditions** stay in the builder, marked "Not used until it's filled in", and are neither stored nor kept when it closes. Text is stored once typing pauses, and on closing.
- **Gone lists and tags** show as "a list that's gone" or "a tag that's gone".
- **Keyboard and screen readers:** each group and condition is a named group ("Condition 2 of 3, in group 1"). Adding one moves focus to its field. Removing one moves it to the next item's box, then the previous, then the group's, where Enter does nothing, as in the Sort menu.

### Saving (`apps/client`)

- **On a built-in preset, a list or a tag:** "Save" beside Reset opens a small dialog with a name. It makes the saved preset, puts back the one it came from (builder's call: its changes live on in the new one), and goes to the new one. One Undo takes back all of it: the app returns to the preset it came from, with its changes. A device's own values, which Undo can't take back, are left alone.
- **On a saved preset:** "Save" stores its view as it is now, without asking, with an Undo notice.
- **"Save as new filter…"** is in the ⋯ menu on every preset, changed or not, and in the palette. From a changed saved preset, it puts that one back to what was saved.
- **The + beside Saved filters** opens a dialog: a name, "Tasks from" (All tasks to start with, or any other preset) and the builder. It stores nothing until Create.
- **No Share or "shared by"** on a saved preset made on a list (builder's call): it isn't the list.
- **Names** follow lists' rules: required, at most the same length, not necessarily distinct.
- **In the sidebar and Browse,** under Saved filters: Rename, Move up, Move down, dragging and Delete, as lists have, sharing their code. No counts (builder's call, as the built-in presets).
- **Delete** happens at once with an Undo notice, as an unused tag's does. On its own page, the app goes to Today first. A tab or start setting that names it falls back to Inbox, as for a list.
- **Search and the palette** offer "Go to" for each, and Settings names them for the tabs and the start.

## Testing

- An acceptance test for each scenario in scope, named after it.
- Unit tests: every field and comparison, days across a daylight-saving change, both groups, depth 1 to 10, gone lists and tags, the conversion of every combination of quick filters matching the same tasks, what new tasks take, and refused values.
- Two devices: a filter changed on both offline; a preset renamed on one and deleted on the other; one saved on the phone opened on the desktop.
- 2,000 tasks with a filter of 50 conditions: no visible delay.
- Screens compared with the wireframe, desktop and phone, dark and light.

## Docs to update

- [Filtering and sorting](../../features/views/filtering-and-sorting.md): rules and scenarios (with this design); what is left is plan 18.
- [Personalization](../../features/app/personalization.md): saving a preset is a change made outside Settings, always the account's.
- [Open items](../../open-items.md) and the [build order](2026-12-15-v1-build-order-design.md).

## Left to the builder

- Names, exact wording and spacing within the wireframe.
