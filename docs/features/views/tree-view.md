# Tree view

Status: Implemented
Release: v1
Related: [Link tasks](../dependencies/link-tasks.md), [Next up](../dependencies/next-up.md), [Soft dependencies](../dependencies/soft-dependencies.md), [Filtering and sorting](filtering-and-sorting.md)

## Summary

The dependency graph shown as an expandable tree: next-up tasks at the root, with their postrequisites underneath.

## Design intent

In #1 and #3. Because the graph is not a tree, a task with several prerequisites appears under each of them. #3 also allowed reversing the tree (starting from final goals, expanding into prerequisites) and remembered which branches were expanded.

## Rules

- The tree shows the tasks that match the current preset and quick filters, plus any incomplete tasks on a path between two incomplete matching tasks. Those connecting tasks are dimmed and marked as outside the filter, so the structure stays true. Under All Tasks without filters nothing is dimmed.
- The tree follows required links only (decided 2026-12-31). A task with only preferred prerequisites left can be done now, so it stays at the top level, with the same "ideally after" hint as in List (see [Soft dependencies](../dependencies/soft-dependencies.md)).
- With the **Next up** filter on, as it is by default in Today, blocked tasks aren't hidden but folded under what they wait on: a blocked task shows if it matches the preset and the other filters, and comes after a next-up task that does too (decided 2026-12-31). So everything at the top level can be done now, and a blocked task whose prerequisites are all outside the preset stays hidden, as on List. Reversing the tree shows the same tasks. In the advanced filter, Next up is a condition like the others: it folds nothing, and leaves blocked tasks out.
- The preset's sorts order the roots, and the tasks under each parent. Upcoming is one tree in date order, not split by day, since a chain of tasks often crosses days.
- Roots are shown tasks with no incomplete required prerequisites among the shown tasks. A completed task is a root only if none of its required prerequisites is shown at all. A root that is still blocked by a task outside the filter shows the same badge as elsewhere (e.g. "1 open prerequisite"). Tasks in a flagged loop that match the filter are shown as roots, marked as part of the loop (see [Sharing](../app/sharing.md)); with Next up on they can't be done now, so they show only under a next-up task they come after, if any.
- Expanding a task shows its postrequisites. Pressing its arrow does it, or the row anywhere but on its title and controls. Pressing the title opens the task.
- Built on Quasar's tree component, as in #3, tidied. Each row is the fold arrow, a small checkbox, then the title, with a count of the different tasks inside ("4 after", or "4 before" when reversed) while collapsed. Quasar's elbow connector lines join each child to its parent. Titles are plain text in the theme's colour, and those outside the filter grey and italic. Tasks that can be done now have a solid green checkbox and those that wait a dashed grey one, so the difference isn't only a colour. Someone who may only view a task sees the same circle, but can't press it. Wireframe: [Quasar tree](../../superpowers/specs/wireframes/2026-12-14-tree-quasar.html) (it loads Quasar from `apps/client/node_modules`).
- After the title and the count, a row shows its badges, its schedule and deadline, what it is ideally after, its list where tasks span several lists, and where else it is (below). The dates are small and grey, as on List, and an overdue deadline red. On phones the dates, "ideally after" and where else it is go on a second line. Tags show only on List (decided 2026-12-31). Wireframe: [rows](../../superpowers/specs/wireframes/2026-12-31-tree-and-list-rows.html).
- Rows have the same menu as on List (see [List view](list-view.md)).
- Rows are 30 px tall, above the 24 px that WCAG 2.2 AA asks of targets, and at least 44 px on phones, for fingers.
- Indent is Quasar's, about 16 px per level. Titles never get cut off: when a deep branch is wider than the screen, the tree scrolls sideways.
- Ticking a task's checkbox completes it, as anywhere else.
- A task with several prerequisites appears under each.
- A **Reverse** button in the page's header reverses the tree; on phones and in narrow windows it is in the header's ⋯ menu, as Sort is (decided 2026-12-31). Reversed: roots are tasks with no incomplete required postrequisites among the shown tasks (a completed one only if none of its required postrequisites is shown at all), and expanding shows prerequisites.
- An incomplete task is never nested under a completed one, in either direction, so showing completed tasks moves no unfinished work.
- Expanded branches are remembered on the device until the user logs out, once for every preset, and separately for each direction, as in #3: the last 500 expanded in each. A branch stays open when what is above it changes, e.g. when the task above it is completed and it becomes a root.
- Whether the tree is reversed is remembered on the device too, once for every preset. It isn't part of a preset, so it never shows as "Changed".
- When tasks change, here or on another device, the rows on screen stay where they are, unless the page is at its very top. Keyboard focus stays with its row. If that row goes, focus moves to the task's row elsewhere, or else to one near it.
- Only the rows near the screen are drawn (see [Tree on Quasar's tree](../../design-decisions/tree-on-quasar.md)).
- At most 5,000 rows are shown from expanded branches. Past that, further branches stay folded, and a line above the tree says so. So a task with more than 5,000 directly under it can't be expanded. Roots are always all shown.
- A setting decides whether expanding a task that appears in several places expands it in each place separately (the default) or everywhere at once. #3 had this setting but never built it.
- A task directly under more than one task says where else it is (e.g. "also under Fix gate +1", or "also at the top level" for a task in a loop), and pressing that lists the places. On phones it shows only how many there are, and a tap lists them (decided 2026-12-31). A task that is repeated only because one above it is says nothing. This replaces #3's toggle that coloured each row by its task.
- Completed tasks are hidden by default, with a toggle to show them.
- By keyboard, the tree is one Tab stop: arrows, Home and End move between rows and fold them, Enter opens the task, Space folds or unfolds, and Tab reaches the controls of the current row.
- When none of the tasks shown wait on each other, a hint above the tree says so. Tasks in a loop do wait on each other, so there is no hint when one of them is shown. The hint can be dismissed, which the device remembers for every preset.

## Scenarios

### Expand a task

- Given "A" before "B"
- When the user expands "A"
- Then "B" is shown under "A"

### Reverse the tree

- Given "A" before "B"
- When the user reverses the tree
- Then "B" is a root and "A" is under it

### Several prerequisites

- Given "A" before "C", and "B" before "C"
- When the user expands "A" and "B"
- Then "C" is shown under each

### Completed prerequisites don't hide a root

- Given "A" before "B", and "A" is completed
- Then "B" is a root

### Loop tasks are roots

- Given "alice" can see a flagged loop between "A" and "B"
- Then "A" and "B" are both roots, marked as part of the loop

### Tasks between matching tasks are shown dimmed

- Given "Buy paint" before "Sand fence" before "Paint fence"
- And the preset matches "Buy paint" and "Paint fence" but not "Sand fence"
- When the user expands "Buy paint" and then "Sand fence"
- Then "Sand fence" is shown under "Buy paint", dimmed and marked as outside the filter
- And "Paint fence" is shown under "Sand fence"

### A blocked root shows its open prerequisites

- Given "A" before "B", and the preset matches "B" but not "A"
- Then "B" is a root
- And "B" shows "1 open prerequisite"

### Next up folds blocked tasks under what they wait on

- Given "Buy paint" before "Paint fence", both due today
- When the user selects Today on the Tree page
- Then "Buy paint" is a root, and "Paint fence" isn't
- And expanding "Buy paint" shows "Paint fence" under it

### Next up hides a task blocked from outside the preset

- Given "Buy paint" before "Paint fence", and only "Paint fence" is scheduled for today
- When the user selects Today on the Tree page
- Then "Paint fence" is not shown

### Preferred links don't nest

- Given "Buy paint" is a preferred prerequisite of "Paint fence", both incomplete
- Then both are roots
- And "Paint fence" shows "ideally after Buy paint"

### Sorts order each level

- Given "A" before "D", and "A" before "C", and an unrelated task "B"
- When the user sorts by title and expands "A"
- Then the roots are "A", then "B"
- And under "A" are "C", then "D"

### Expanding a repeated task expands only that place by default

- Given "A" before "C", and "B" before "C", and "C" before "D"
- And the user expanded "A" and "B"
- When the user expands "C" under "A"
- Then "D" is shown under "C" under "A"
- And "C" under "B" stays collapsed

### Expanding a repeated task everywhere

- Given the setting to expand repeated tasks everywhere is on
- And "A" before "C", and "B" before "C", and "C" before "D"
- And the user expanded "A" and "B"
- When the user expands "C" under "A"
- Then "D" is shown under "C" under both "A" and "B"

### A repeated task says where else it is

- Given "A" before "C", and "B" before "C"
- When the user expands "A"
- Then "C" under "A" says it is also under "B"

### Expanded branches are remembered

- Given the user expanded "A"
- When they leave the tree and come back
- Then "A" is still expanded

### An expanded branch stays open when the task above it is completed

- Given "A" before "B" before "C", and the user expanded "A" and "B"
- When the user completes "A"
- Then "B" is a root, still expanded, with "C" under it

### Showing completed tasks moves no unfinished one

- Given "A" before "B", and "A" is completed
- When the user turns on showing completed tasks
- Then "A" and "B" are both roots

### Reversing is remembered

- Given the user reversed the tree
- When they switch to another preset on the Tree page
- Then its tree is reversed too, and neither preset says it is changed

### Nothing to nest

- Given "A" and "B" aren't linked
- When the user opens the tree
- Then both are roots, and a hint says that they don't wait on each other
- And once the user dismisses it, it doesn't come back

### Completed tasks hidden by default

- Given "A" is completed
- Then "A" is not shown in the tree
- And when the user turns on showing completed tasks, "A" is shown

## Open questions

- **Focus on a task** (deferred past v1, 2026-12-14): make any task the top of the tree, with a trail back up (as Workflowy and Logseq zoom into a branch), from a row's menu or a long press. Options: add it in a later release; or don't offer it. Wireframe: [depth and focus](../../superpowers/specs/wireframes/2026-12-14-tree-depth-and-focus.html) (option B).
