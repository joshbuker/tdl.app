# Plan 9: Sorts

Date: 2026-12-29. The author answered the open questions on 2026-12-29 and allowed it to be built before reading this document, on a branch that isn't merged until they have looked at it. Calls the author didn't make are marked "builder's call".

## Intent

Plan 9 of the [v1 build order](2026-12-15-v1-build-order-design.md). Filters say which tasks are shown; sorts say which comes first. Together with dependency order they answer #3's Agenda question: "if I work top to bottom, what order makes sense?"

## Goals

- **Every v1 sort** of [Filtering and sorting](../../features/views/filtering-and-sorting.md): fields, computed sorts and dependency order, each later one breaking ties in those before it.
- **Today starts with the most urgent task** (the author, 2026-12-29).
- **Remembered** by each preset, synced, and put back by "Changed · Reset".
- **One implementation** in the domain, for every page.

## Non-goals

- Sorting by priority (v2) or anything the spec doesn't list, such as duration, list or tag.
- Dragging tasks into an order of the user's own.
- Showing on a row the number it was sorted by.
- Saved presets and the advanced filter (plan 10).

## Anti-goals

- **An order nobody can explain:** the Sort button says what the page is sorted by, and equal tasks always fall back to the same order.
- **Tasks without a value on top:** sorting by deadline must not start with everything that has none.
- **Sorting logic in components.**

## Constraints

- Offline first, WCAG 2.2 AA, translations from day one, business logic out of components. No new dependencies.

## Approaches

1. **One setting per preset holding the ordered list of sorts** (chosen). The order is the meaning, so it changes as a whole. Two devices changing the sorts offline keep the newest, as for the order of lists.
2. **A setting for each sort, with a rank:** offline changes would merge into an order that neither device chose.
3. **A few fixed orders to pick from** ("Most urgent", "By date"): simpler, but the spec asks for sorts that combine.

## Design

### What is stored (`packages/domain`)

`PresetView` gains `sorts`, stored as `preset.<PresetId>.sorts`: a list of `{ by, direction }`, each `by` at most once. `direction` is `asc` or `desc`; dependency order has only `asc`.

| `by` | Sorts by | First, unless turned round |
| --- | --- | --- |
| `dependency` | prerequisites before what waits on them | (can't be turned round) |
| `highPriority` | whether the prioritize date has passed | flagged |
| `effectiveDeadline` | the earlier of its own and implied deadline | earliest |
| `blocksDirectly` | incomplete tasks waiting on it directly | most |
| `blocksTotal` | incomplete tasks waiting on it, directly or through others | most |
| `title` | title | A |
| `schedule` | scheduled day and time | earliest |
| `deadline` | its own deadline | earliest |
| `prioritizeDate` | its own prioritize date | earliest |
| `createdAt` | when it was added | oldest |
| `completedAt` | when it was completed | newest |

**Defaults:** Today has high priority, effective deadline, then blocks in total (the author; "the most work" read as the total is the builder's call). Every other preset has none, and shows tasks as they were added.

### What the order is (`packages/domain`)

- **With no sorts** nothing changes: incomplete tasks first, oldest first; Upcoming's days by time. One exception: each day of Upcoming now puts completed tasks last too, sorted or not, so adding a sort doesn't move them.
- **Ties** after the last sort keep that order.
- **Completed tasks come after incomplete ones** whatever the sorts, and are sorted among themselves (builder's call). The computed sorts and dependency order are about work still to do, so for completed tasks they count as equal. So Today still lists completed tasks in the order they were completed.
- **A task without the value comes last** in either direction (builder's call, as priority's rule in v2).
- **Dates:** a deadline without a time counts as the end of its day, a prioritize date without one as the start, as they do for overdue and high priority. A schedule goes by day, then tasks with a time, then those without, as in Upcoming. Latest first turns the days and times round, and tasks without a time still come last in their day.
- **Titles** ignore case and accents, and count numbers as numbers ("Step 2" before "Step 10").
- **Blocks** count hard links between incomplete tasks the user can see, each task once. Links in a loop don't count, as for dates.
- **Dependency order:** repeatedly takes, of the tasks whose incomplete prerequisites (hard or soft) are all placed, the first by the sorts after it. A prerequisite that the page doesn't show still counts for what is behind it: with "A" before "B" before "C" and "B" hidden, "A" comes before "C". Links in a loop don't count.
- **Sorts before dependency order win over it:** it orders only tasks they leave equal. The menu puts it wherever the user does (builder's call).
- **Upcoming** keeps its days in date order, and the sorts order each day, in place of times first (the author).

### Changed and Reset

- A preset whose sorts differ from its default is changed. Reset puts them back.
- "Show them" on an empty page leaves sorts alone, as they hide nothing.

### The menu (`apps/client`)

As in [this plan's wireframe](wireframes/2026-12-29-sorts.html).

- **The Sort button** in the header says the first sort and how many follow: "Sort: Own deadline +1", or "Sort" with none. Below 1280 px (more with larger text) it shows only "Sort", then only an icon; its tooltip and name still say the rest. Where the header is narrow, and on phones, Sort is in ⋯, with that text under it (builder's call: phones have no room for it in the header).
- **It opens** a popover on wide screens and a sheet from the bottom on phones, as the filters do. A tap applies at once and the menu stays open.
- **"Sorted by":** the sorts in order, numbered. Each has a button for its direction, in words ("Earliest first"), and Move up, Move down and Remove. Buttons rather than dragging, so it works the same by touch, keyboard and screen reader (builder's call). With none: "In the order they were added", or on Upcoming "By day, then time".
- **"Then by"** ("Sort by" while there are none): the sorts not used yet, in the table's order. A tap adds one at the end.
- **Names:** Dependency order, High priority, Deadline or implied, Blocks directly, Blocks in total, Title, Schedule, Own deadline, Prioritize date, Date added, Date completed.
- Focus stays on the button pressed while it is there; once it has gone, it goes to the sort's own row, or to the one now in its place, where a second Enter does nothing. It returns to the Sort button when the menu closes. A window that narrows or widens enough to move Sort closes the menu, and focus goes to the button Sort is under now.

## Testing

- An acceptance test for each scenario in scope: in Filtering and sorting, "Dependency order puts prerequisites first", "Most-blocking first", "Tiebreak sorting" and the new ones below; in Soft dependencies, "Soft prerequisite orders dependency order".
- Unit tests for each sort both ways, missing values, ties, completed tasks, dependency order (hidden prerequisites, loops, sorts before it, a random graph against its rule), Upcoming's days, validation, and what a tap stores.
- Quick taps in the menu each count. Keyboard, screen reader names, 320 px and larger text. Screens against the wireframe, dark and light, desktop and phone.
- 2,000 tasks sorted by dependency order and blocks in total are meant to take well under a tenth of a second; the test only fails at half a second, so a busy machine doesn't break it.

## Docs to update

- [Filtering and sorting](../../features/views/filtering-and-sorting.md): the rules above and the new scenarios. It stays Specified for plans 10 and 18.
- [Soft dependencies](../../features/dependencies/soft-dependencies.md): to Implemented.
- [Personalization](../../features/app/personalization.md), [Open items](../../open-items.md), the [build order](2026-12-15-v1-build-order-design.md).

## Left to the builder

- Names in code, spacing within the wireframe, and what the menu shares with the filters' menu.
