# Tree view

Status: Proposed
Release: v1
Related: [Link tasks](../dependencies/link-tasks.md)

## Summary

The dependency graph shown as an expandable tree: next-up tasks at the root, with their postrequisites underneath.

## Design intent

In #1 and #3. Because the graph is not a tree, a task with several prerequisites appears under each of them. #3 also allowed reversing the tree (starting from final goals, expanding into prerequisites) and remembered which branches were expanded.

## Rules

- The tree shows the tasks that match the current preset and quick filters, plus any tasks on a path between two matching tasks. Those connecting tasks are dimmed and marked as outside the filter, so the structure stays true. Under All Tasks nothing is dimmed.
- Roots are shown tasks with no incomplete prerequisites among the shown tasks. A root that is still blocked by a task outside the filter shows the same badge as elsewhere (e.g. "1 open prerequisite"). Tasks in a flagged loop are shown as roots, marked as part of the loop (see [Sharing](../app/sharing.md)).
- Expanding a task shows its postrequisites.
- Built on Quasar's tree component, as in #3, tidied. Each row is the fold arrow, a small checkbox, then the title, with a count of hidden tasks ("4 after") while collapsed. Quasar's elbow connector lines join each child to its parent. Titles are white, and next-up tasks have a green checkbox. Wireframe: [Quasar tree](../../superpowers/specs/wireframes/2026-12-14-tree-quasar.html) (it loads Quasar from `apps/client/node_modules`).
- Rows are at least 24 px tall (WCAG 2.2 AA target size) and taller on phones, for fingers. Quasar's dense rows are about 21 px, so they're padded out.
- Indent is Quasar's, about 16 px per level. Titles never get cut off: when a deep branch is wider than the screen, the tree scrolls sideways.
- Ticking a task's checkbox completes it, as anywhere else.
- A task with several prerequisites appears under each.
- Reversed: roots are tasks with no incomplete postrequisites, and expanding shows prerequisites.
- Expanded branches are remembered.
- A setting decides whether expanding a task that appears in several places expands it in each place separately (the default) or everywhere at once. #3 had this setting but never built it.
- A task that appears in more than one place says where else it is (e.g. "also under Fix gate"). This replaces #3's toggle that coloured each row by its task.
- Completed tasks are hidden by default, with a toggle to show them.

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

### Completed tasks hidden by default

- Given "A" is completed
- Then "A" is not shown in the tree
- And when the user turns on showing completed tasks, "A" is shown

## Open questions

- **Focus on a task** (deferred past v1, 2026-12-14): make any task the top of the tree, with a trail back up (as Workflowy and Logseq zoom into a branch), from a row's menu or a long press. Options: add it in a later release; or don't offer it. Wireframe: [depth and focus](../../superpowers/specs/wireframes/2026-12-14-tree-depth-and-focus.html) (option B).
