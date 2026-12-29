# Plan 8: Quick filters

Date: 2026-12-29. Brainstormed on 2026-12-29. The author allowed it to be built before reading this document, on a branch that isn't merged until they have. Calls the author didn't make are marked "builder's call".

## Intent

Plan 8 of the [v1 build order](2026-12-15-v1-build-order-design.md). A preset answers "which tasks am I looking at"; quick filters answer "which of these can I do now", in one or two taps and without leaving the page: @Phone, only Home, that fits in 15 minutes.

## Goals

- **The quick filters** of [Filtering and sorting](../../features/views/filtering-and-sorting.md): list, deadline, next up, tags (any, all, none, "no tags") and "fits in the time available", on every preset.
- **All or any:** a switch that says how the filters combine.
- **Remembered** by each preset and synced, with "Changed · Reset" when a preset differs from its defaults.
- **New tasks fit the filters** where that is clear, and say so when they are hidden.
- **The layout** of the [navigation wireframe](wireframes/2026-12-14-navigation-v2.html), with menus as in [this plan's wireframe](wireframes/2026-12-29-quick-filters.html).

## Non-goals

- Sorts (plan 9), saved presets (plan 10), assignee and participant filters (plan 18), priority and status filters (v2).
- "Any of these, but not that" within the Tags filter. It has one switch.
- Filters in the page's address.

## Anti-goals

- **A page that hides tasks without saying so.** A filter that is on is always visible in the row.
- **Losing a filter** because another device changed a different one.
- **Filtering logic in components,** or written again for each page.

## Constraints

- Offline first, WCAG 2.2 AA, translations from day one, business logic out of components.
- The protocol changes freely until v1. No new dependencies are expected.

## Approaches

1. **Each filter its own synced setting on its preset** (chosen by the author on 2026-12-29). Offline changes to different filters on two devices are both kept, and a device's own value works as for the toggles.
2. **One setting holding all of a preset's filters:** simpler to read and write, but one of two such changes is lost.
3. **Filters in the page's address:** easy to share, but presets wouldn't remember them across devices, which the spec requires.

## Design

### What is stored (`packages/domain`)

`PresetView` gains five properties, stored as `preset.<PresetId>.<property>` beside the existing ones. Each has "off" as its default:

| Property | Value |
| --- | --- |
| `filterLists` | list IDs, each once, at most 100; empty is off |
| `filterTags` | `null`, `{ mode: 'any' \| 'all' \| 'none', tagIds }` with 1 to 100 IDs, each once, or `{ mode: 'untagged' }` |
| `filterDeadline` | `null`, `'overdue'`, `'today'`, `'week'`, `'any'` or `'none'` |
| `filterFits` | `null`, or a duration as tasks store it (`PT15M`) |
| `filterMatch` | `'all'` (default) or `'any'` |

**Next up** is the existing `showBlocked`, turned round: on is `showBlocked: false`. So nothing stored changes, and Today still starts with it on.

### What matches (`packages/domain`)

One function decides whether a task passes a preset's filters. `presetTasks` and `upcomingTasks` both use it, so every later page does too.

- **List:** the task is in any of the lists.
- **Tags** match by title, ignoring case, as a tag's page does. Any: at least one of them. All: every one. None: none of them. Untagged: no tag the user can see.
- **Deadline** goes by the effective deadline's day in the account's time zone. Overdue: as the row's overdue mark says, so never a completed task. Today: that day is today, and everything overdue (the author, 2026-12-29). Next 7 days: from today to 7 days from today, both included, and everything overdue (the author, 2026-12-29). Any deadline, No deadline: whether there is one.
- **Fits in:** the duration is that long or less, a day counting as 24 hours. No duration doesn't match.
- **All or any** combines those four. With one of them on, it makes no difference.
- **The preset always applies,** also under Any: filters narrow a preset and never add to it (builder's call).
- **Next up, "Show completed" and "Tasks scheduled later" always apply** too, outside All or Any (builder's call). Otherwise switching to Any on Today would bring back the blocked tasks it exists to hide.
- **Completed tasks,** when shown, must pass the filters as well.
- **A list or tag that is gone** (deleted, trashed, unshared) is ignored in a filter. If none is left, the filter counts as off (builder's call). The stored value isn't touched, so restoring the list brings the filter back. Ticking others in the menu keeps the gone ones stored too.
- `hiddenCount` counts what the filters hide as well as the toggles.

### Which filters a preset offers (`packages/domain`)

- **List** isn't offered on Inbox and a list's own page, which show one list, or on Shared with me, whose lists the user can't see (builder's call).
- The rest are offered everywhere. A stored value for a filter that isn't offered is ignored.

### Changed and Reset

- A preset is **changed** when its page, its toggles, any filter that counts as on, or All or Any differs from the default. "Changed · Reset" ends the row, a dot marks the preset in the sidebar, Browse and the phone's tabs, and screen readers hear "changed".
- **Reset** puts all of it back, the page included, as the wireframe says, writing every stored value that differs, each where its value comes from (this device's own, or the account's). That includes filters for lists and tags that are gone, so nothing comes back after a Reset. If that changes the page, the app goes there.
- **The empty page's button** does something else: it shows what is hidden, so it turns the filters off and the toggles on. It is now called "Show them", so that two buttons called Reset don't differ (builder's call).
- **Counts** beside presets, lists and tags leave filters out (builder's call): they say how much there is to do there.

### The row (`apps/client`)

- **In order:** List, Deadline, Next up, then the chips of any other filters that are on, "+ Filter" (Tags, Fits in), the All or Any switch while two or more filters that it combines are on, or while it says Any, so it is never set unseen (builder's call), and "Changed · Reset" at the end. On phones the row scrolls sideways, and Reset comes first.
- **A chip that is on** is filled and says what it filters: "List: Home +1", "Any of: Errands, Phone", "Due: Next 7 days", "Fits in 15 min". Its ✕ turns it off, as a button of its own with a name ("Remove the list filter").
- **Next up** is a plain on/off button.
- **Menus** are popovers on wide screens and sheets from the bottom on phones, as the tag picker is. A tap applies at once. Lists and tags are checkboxes and the menu stays open; deadlines and lengths close it.
- **Tags:** the Any, All, None switch, then "No tags", then the user's tags, one row for each title (builder's call). "No tags" and ticked tags exclude each other.
- **Fits in:** 5, 15 and 30 minutes, 1, 2 and 4 hours, and a box for any other, typed as "45m", "45 min", "2h" or "1 day", with the error under it. Task lengths are entered as a number and a unit today, so this needs a small parser of its own.
- Focus returns to the chip when a menu closes, or to the next thing in the row if the chip is gone.
- "Show blocked tasks" leaves the ⋯ menu. The palette's commands for it become "Show only next-up tasks" and "Show blocked tasks too", and it gains "Reset this page" while the preset is changed.

### New tasks

- **The list:** if exactly one list is filtered for and the user can add tasks to it, new tasks start there; otherwise as without filters.
- **The tags:** All gives all its tags, Any with one tag gives that one, and otherwise none. Of tags with the same title, the first in the user's order is taken.
- **Under Any with two or more filters** nothing is taken, as no one of them has to match (builder's call).
- This holds wherever the create dialog is opened over the page: + Add task, its shortcut, the palette and search.
- They work as a tag's page does today: every task added while the dialog is open starts with them, and they can be removed there.
- **Hidden anyway:** if the new task belongs to the preset showing but its filters or toggles hide it, the "Added" notice also says "A filter hides it here". The notice is made before the task is, so it is added to once the task is there.

## Testing

- An acceptance test for each scenario in scope, named after it: in Filtering and sorting, those on lists, tags, deadlines, next up, time available, any of the filters, new tasks, and Reset; in Tags, "Filter by any of several tags" and "Filter by all tags". "Filter by tag across own and shared tags" waits for plan 17.
- Unit tests for matching (every filter, All and Any, gone lists and tags, completed tasks, Upcoming), validating the settings, what counts as changed, and what new tasks take.
- Two devices changing different filters offline keep both.
- Keyboard and screen reader names, and nothing scrolling sideways but the row, at every width. Screens compared with the wireframe, desktop and phone, dark and light.

## Docs to update

- [Filtering and sorting](../../features/views/filtering-and-sorting.md): to Specified, saying what is left for plans 9, 10 and 18, with scenarios for "no tags" and Reset, that Next up stays outside All or Any, and where List isn't offered.
- [Tags](../../features/organization/tags.md): what is left is plan 17.
- [Personalization](../../features/app/personalization.md): the toggles it names.
- [Open items](../../open-items.md) and the [build order](2026-12-15-v1-build-order-design.md).

## Left to the builder

- Names, exact wording and spacing within the wireframe, and how menus share code with the tag and list pickers.
