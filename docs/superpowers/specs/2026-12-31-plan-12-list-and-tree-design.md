# Plan 12: List and Tree

Date: 2026-12-31. Approved by the author on 2026-12-31. The author answered the questions about behavior and looks on 2026-12-31. Calls the author didn't make are marked "builder's call".

## Intent

Plan 12 of the [v1 build order](2026-12-15-v1-build-order-design.md). List answers "what is there to do"; Tree answers "what does doing this unlock", and reversed, "what does this goal still need". Both show the same tasks, through the same presets, filters and sorts.

## Goals

- **[List view](../../features/views/list-view.md) in full:** rows gain a notes icon, how many tasks they block, and a menu.
- **[Tree view](../../features/views/tree-view.md) in full,** in place of its placeholder.
- **Always right:** a change made here or on another device shows in the tree at once, with the same branches open.
- **One place that decides** what the tree holds: plain code in the domain, tested without a screen.

## Non-goals

- Making or removing links from the tree, by dragging or from the row menu.
- Focus on a task (deferred past v1), an Expand all button, and a command for Reverse.
- Drawing only the rows on screen in List.
- Tags, subtask progress, notes and blocks counts, and the high priority flag on tree rows: the author chose title and dates.

## Anti-goals

- **Something you can do now hidden in a folded branch,** without a filter having asked for it.
- **#3's tree code:** loading branches one by one and correcting the component afterwards.
- **Tree logic in components.**

## Constraints

- Offline first, WCAG 2.2 AA, translations from day one, business logic out of components. No new dependencies.
- Built on Quasar's tree (2.37.0 is installed).

## Approaches

1. **Work out the open part of the tree afresh from the tasks and the open branches** (chosen; recommended to the author, who had no strong preference). Never stale, folded branches cost almost nothing, and expanding everywhere is a rule about which branches count as open. The open part is rebuilt on every change, so it is measured.
2. **Load each branch when it is opened,** Quasar's built-in way and #3's. Least code at first, but branches go stale when tasks change, and remembered ones reopen level by level.
3. **Our own tree component.** Full control, but arrow keys, screen reader support and drawing only the rows on screen would be ours to build and keep.

## Design: which tasks the tree holds (`packages/domain`)

Worked out in this order:

1. **Matching tasks:** those of the preset that pass its filters and its completed and later toggles, as on List, leaving the Next up quick filter aside.
2. **Next up on:** of the incomplete matching tasks, keep those that are next up, and the blocked ones that come after one of those along required links. Completed tasks follow their own toggle.
3. **Connecting tasks:** every incomplete task the user can see on a path of required links between two incomplete tasks kept so far. Completed tasks connect nothing, so showing them never rearranges the work still to do (builder's call). They are dimmed and marked as outside the filter. They can be of any list, and may be ones a toggle hides.

- **Links that count** are required, and not part of a flagged loop. Paths in steps 2 and 3 go through incomplete tasks only: once a task in the middle is completed, nothing waits through it.
- **The advanced filter** replaces the quick filters, Next up included, so a Next up condition in it filters as any other condition does.
- **Hidden tasks:** the "filters hide everything" page and the "A filter hides it here." notice go by what the tree holds, so a blocked task folded in a branch isn't hidden.
- Preset results on the other pages don't change.

## Design: how they nest (`packages/domain`)

- **A task goes under each task held that it waits on** (reversed: under each that waits on it). One rule covers completed tasks both ways: an incomplete task never goes under a completed one (builder's call). So with completed tasks shown, "A" (done) before "B" gives two roots, and reversed, "A" is under "B".
- **Roots** are the tasks that go under nothing. A task in a flagged loop that matches the filter is always a root too, with the "in a loop" badge, unless Next up is on: a loop's tasks can't be done now, so they then show only under a next-up task they come after, if any (builder's call).
- **Order:** the roots, and the tasks under each parent, are in the order the preset's sorts give all the tasks held, completed ones last. Without sorts it is the preset's own order. On Upcoming it is by day, then as within a day on List (completed ones last in their day), and connecting tasks come after the rest.
- **A place** is the way down to a task, from its root. A task has one place for every way to it.

What the domain gives for each row: the task, its place, its depth, whether it is open or can be, whether it is dimmed, and:

- **The count while folded,** "4 after", or "4 before" when reversed: the different tasks anywhere inside, dimmed ones included.
- **The badge "1 open prerequisite",** when a task has open required prerequisites and the tree shows none of them. It counts all of them, as elsewhere.
- **Where else it is:** the other tasks it goes directly under, each once, in the order of the tree (builder's call). A task that is only repeated because one above it is says nothing: the one above says it. A loop's task that is also under something says "also at the top level".

### Open branches

- **What is kept** is a list of open places for each direction, on this device only, for every preset at once. It is stored beside the recent tasks (`packages/app-core`), and logging out clears it as it does those.
- **What was open inside a folded branch is kept,** so it opens again as it was.
- **Open branches survive changes above them** (builder's call). A stored place is read from after its last step that no longer holds: a task that isn't in the tree, or isn't directly above the next one any more. If what is left starts at a root, it is open there. If not, as when a task that was a root now waits on another, it is open wherever the tree has that way down. So when "Buy paint" is completed and "Paint fence" becomes a root, it stays open, whether completed tasks show or not, and Undo puts both back as they were. The same goes for links changed on another device, and for a preset without "Buy paint".
- **Folding a branch** removes every stored place that opens it.
- **Expand repeated tasks everywhere,** a new setting under Tasks in Settings, off by default, and overridable on a device like the others. While it is on, a task is open wherever it is if any of its places is open, and folding it closes all of them. Turning it off brings back the places as they are stored.
- **At most 500 places** are kept for each direction, the newest first, and at the next change each place loses the part down to its last task that is no longer on the device. Tasks in the Trash still count, as they can come back (builder's call).
- **At most 5,000 rows are built from open branches.** The roots are always all there, as List shows every task, and don't count. Tasks that split and join again double the rows with each step, so expanding everywhere could ask for millions. Past the limit, further branches stay folded, and a line above the tree says that too many are open to show them all (builder's call).

## Design: the Tree page (`apps/client`)

As in the [wireframe](wireframes/2026-12-31-tree-and-list-rows.html).

- **Quasar's tree draws the open rows** it is given. A folded task with something under it gets one stand-in child, so that it has an arrow.
- **Only the rows on screen are drawn,** with Quasar's option for it, and a screen of them above and below. A trial with 3,000 rows (2026-12-31) showed that drawing them all is too slow: unfolding even 500 took about 0.4 seconds on a computer, against under 0.1 for 1,000 with the option. The option on its own isn't enough, though. While a page scrolls without a pause it shows nothing, End and a held arrow key lose focus, and rows jump when more than a few change above them. Code of ours around it, without reaching into Quasar, mends all of that: it draws rows as the page scrolls, gives focus back to a row that is drawn again, and keeps the first row on screen where it was. So the limit stays at 5,000 rows. Safari and Firefox weren't tried.
- **A row,** in order: the arrow, the checkbox, the title, the count, the badges, the dates, the list's chip where the tasks held span lists, where else it is, and ⋮. A task with preferred prerequisites also says "ideally after …". A completed title is crossed out.
- **What can be done now** has a solid green circle, and what waits a dashed grey one, so the difference isn't only a colour (WCAG 1.4.1; builder's call). Screen readers hear "next up" or "waiting". Where the user may only view a task, the same circle shows but can't be pressed. List keeps its "Next up" badge.
- **On phones** the dates, "ideally after" and where else it is go on a second line, and a long press takes the place of ⋮. Rows are at least 44 px tall there, and at least 24 px elsewhere.
- **Dates** read as on List: the schedule with ↻ when it repeats, and the effective deadline, red with "Overdue" when it has passed.
- **Dimmed titles** are italic, keep a contrast of 4.5:1, and say "outside the filter" to screen readers and in a tooltip.
- **Where else it is** is a button: "also under Fix gate latch +1" on wide screens, and an icon with the number of places on phones. It opens the list of them, in a popover or a sheet. The list is for reading only (builder's call).
- **Wide rows** scroll the tree sideways, not the page. Titles are never cut off.
- **Pressing** the title opens the task, the arrow folds or unfolds, and so does the rest of the row, as Quasar's tree has it.
- **By keyboard:** one Tab stop for the tree. Up, Down, Home and End move between rows, Right and Left unfold and fold or go in and out, Enter opens the task, and Space folds or unfolds. Tab goes on to the controls of the row that has focus, and only that row's (builder's call). In Quasar's tree Enter folds as Space does, there is no public way to focus a row, and moving to a row that isn't drawn loses focus, so all three need code of ours around it.
- **Completing** works as on List: the warning about open prerequisites, Undo, sounds, and focus moving on when the row goes: to the branch that was under it, or else the next row. When rows change for any other reason, focus and the rows on screen stay put. If the focused row is folded away, as when its root now waits on a folded task, focus goes to the nearest task above it.
- **Upcoming** is one tree, not split by day.

### Reverse

- **A button in the header,** beside Sort, only on Tree. It looks pressed while reversed, and says so to screen readers. Where Sort moves into ⋯, on phones and in narrow windows, Reverse goes with it, as a ticked item.
- **Remembered on the device,** once for every preset, as in #3. It isn't part of a preset, so it never shows as "Changed" (builder's call).

### When there is nothing to nest

- **A hint above the tree** when it holds tasks but none goes under another: "None of these tasks wait on each other. Link tasks in a task's detail, and they branch here." It has a Dismiss button, remembered on the device for this page, and goes by itself once something nests. Graph and Calendar get theirs in plans 13 and 14, from the same component.
- The other two empty states are List's.

## Design: List rows and the row menu (`apps/client`)

- **Notes icon** after the title when the notes hold more than spaces. Named "Has notes" for screen readers.
- **Blocks:** an arrow and the number of incomplete tasks waiting on it, directly or through others, named "Blocks 4 tasks". It is the count that the "Blocks in total" sort goes by, from the same code. Nothing shows for 0, or on a completed task.
- **The menu,** the same component on List and Tree: Open, Skip this occurrence, Complete forever, Delete, in task detail's words and by its rules on who may do what. Someone who may only view the task gets Open alone.
  - Its actions are shared with task detail rather than copied, with the same notices and Undo.
  - After Delete or Complete forever, focus goes to the next row, as when a task is completed.
  - On phones it is a sheet titled with the task, and the press that opened it neither opens the task nor brings up the browser's own menu for links. A desktop window as narrow as a phone has no ⋮ either, so there a right click opens it too.

## Testing

- **An acceptance test for each scenario** of List view and Tree view, "Presets work on every page" in Filtering and sorting, and Skip and Complete forever from a row in Recurring tasks.
- **Unit tests** for which tasks are held (each step, All and Any, the advanced filter, toggles, lists the user can't see), nesting in both directions, completed tasks, loops, counts, badges, where else, order, Upcoming, open places (folding, completing and Undo with completed tasks hidden and shown, links added and removed above, other presets, everywhere, both limits), and validation of what is stored.
- **A random graph against the rules:** every task held is reachable from a root, no incomplete task is under a completed one, showing completed tasks moves no incomplete one, and both directions hold the same tasks.
- **Speed:** with 2,000 tasks and 3,000 links, working out the tree with 500 rows open is meant to take well under a tenth of a second. The test only fails at half a second.
- **In the browser:** keyboard, roles and screen reader names (axe isn't wired into the tests yet, and adding it is a choice of its own), 320 px, larger text, both themes, desktop and phone against the wireframe. On Android: the long press, and scrolling a large tree both ways.

## Docs to update

- [List view](../../features/views/list-view.md) and [Tree view](../../features/views/tree-view.md): the rules and scenarios for the calls above, then Implemented.
- [Personalization](../../features/app/personalization.md) for the setting, [Recurring tasks](../../features/scheduling/recurring-tasks.md) for the row menu, [Filtering and sorting](../../features/views/filtering-and-sorting.md).
- [Open items](../../open-items.md): "Notes for plan 12" goes, with the follow-ups this settles. The [build order](2026-12-15-v1-build-order-design.md).
- The README: the Tree page is there, with a picture of it.

## Left to the builder

- Names in code, spacing within the wireframe, icons, and the exact wording of new texts.
- How the open rows and the stand-in children are handed to Quasar's tree.
