# Graph view

Status: Proposed
Release: v1
Related: [Tree view](tree-view.md)

## Summary

The dependency graph drawn as nodes and arrows that the user can pan, zoom and click.

## Design intent

Partly built in #3 as a force-directed graph. Nodes were sized by how many tasks they block and colored by state (completed, next up, blocked), so bottlenecks stood out.

## Rules

- The graph shows the tasks that match the current preset and quick filters, plus any tasks on a path between two matching tasks, dimmed and marked as outside the filter (as in [Tree view](tree-view.md)).
- Two layouts, switched by a Clusters | Steps toggle in the header; each preset remembers its layout along with its page. Wireframe: [graph layouts](../../superpowers/specs/wireframes/2026-12-14-graph-layouts.html).
  - **Clusters**, free-floating as in #3 (force-directed): nodes push apart, links pull together, and the picture settles into clusters.
  - **Steps**, in columns left to right: a task's column is one more than the furthest-right column among its incomplete shown prerequisites, and a task with none is in column 1 (so column 1 holds the roots, as in the tree, including tasks in a flagged loop). Completed tasks don't count. Order within a column is chosen to reduce crossing arrows. On phones the columns scroll sideways.
- Arrows point from prerequisite to postrequisite.
- Node size reflects how many incomplete tasks it blocks in total, counting tasks outside the filter too, so a bottleneck looks the same under any preset.
- Completed, next-up and blocked tasks look different.
- Clicking a node opens the task.
- Dragging the background, or a plain drag anywhere, pans the view. Dragging a node is a separate, deliberate gesture: on phones a long press starts it; on desktop, dragging a handle that appears on the node on hover and on keyboard focus (at least 24 px, per WCAG 2.2), or holding Shift while dragging the node. Shift is used because Alt and Super drags move windows on Linux desktops.
- A drag mode in the header decides what dragging a node does. More modes may be added later.
  - **Move**: moves the node (Clusters only, since Steps places every node itself).
  - **Add postrequisite**: dropping it on another task makes that task a postrequisite of the dragged one.
  - **Add prerequisite**: dropping it on another task makes that task a prerequisite of the dragged one.
- Links made by dragging follow the same rules as anywhere else, and rejections are explained (see [Link tasks](../dependencies/link-tasks.md)).
- Keyboard: with a node focused, M moves it with the arrow keys and L links it to a task chosen by search, following the drag mode's direction. Exact keys to be settled with [Keyboard shortcuts](../app/keyboard-shortcuts.md).
- Non-dragging alternative (see [Accessibility](../../design-decisions/accessibility-wcag-aa.md)): linking is also available from the task's prerequisites and postrequisites, and from the node's own menu.
- Redundant links are hidden by default. A toggle shows them, marked as redundant.

## Scenarios

### Open a task from the graph

- Given "A" before "B"
- When the user clicks "B" in the graph
- Then "B" opens

### Bottlenecks stand out

- Given "A" blocks 5 tasks and "C" blocks none
- Then "A" is drawn larger than "C"

### Tasks between matching tasks are drawn dimmed

- Given "Buy paint" before "Sand fence" before "Paint fence"
- And the preset matches "Buy paint" and "Paint fence" but not "Sand fence"
- Then all three are drawn, with "Sand fence" dimmed and marked as outside the filter

### Steps layout puts a task right of its furthest prerequisite

- Given "A" before "B" before "C", and "D" before "C"
- When the user switches the graph to Steps
- Then "A" and "D" are in column 1, "B" in column 2 and "C" in column 3

### Completing a task moves the tasks after it left

- Given "A" before "B", shown in Steps
- When "A" is completed
- Then "B" is in column 1

### Link by dragging, adding a postrequisite

- Given "Buy paint" and "Paint fence" are shown and not linked, and the drag mode is "Add postrequisite"
- When the user drags "Buy paint" onto "Paint fence"
- Then "Buy paint" is a prerequisite of "Paint fence"

### Link by dragging, adding a prerequisite

- Given "Buy paint" and "Paint fence" are shown and not linked, and the drag mode is "Add prerequisite"
- When the user drags "Paint fence" onto "Buy paint"
- Then "Buy paint" is a prerequisite of "Paint fence"

### Move a node by dragging

- Given the Clusters layout and the drag mode is "Move"
- When the user drags "Buy paint" to an empty spot
- Then "Buy paint" stays where it was dropped, and no link is made

### Shift-drag on desktop

- Given the drag mode is "Add postrequisite"
- When the user holds Shift and drags "Buy paint" onto "Paint fence"
- Then "Buy paint" is a prerequisite of "Paint fence"

### A plain drag pans

- Given any drag mode
- When the user drags across the graph without starting a node drag (a quick drag on a phone)
- Then the view pans, and no node moves or links

### Dragging follows the link rules

- Given "A" before "B", and the drag mode is "Add postrequisite"
- When the user drags "B" onto "A"
- Then no link is made, and the user is told it would create a cycle

### Show redundant links

- Given "A" before "B" before "C", and a redundant link "A" before "C"
- Then the "A" to "C" link is not drawn
- And when the user turns on redundant links, it is drawn, marked as redundant

## Open questions

- **Whether moved nodes stay put** in Clusters (pinned until reset, as in many graph tools) or drift again as the picture resettles.
- **Which drag mode is chosen by default**, and whether it is remembered per preset or per device.
