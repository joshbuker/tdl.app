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
- Dragging:

  | | Desktop | Phone |
  |---|---|---|
  | Drag the background | Pan | Pan |
  | Drag a node's body | Move it (Clusters); pan (Steps) | Pan, so fingers landing on nodes don't get in the way |
  | Drag the node's handle, or Shift-drag its body | Link, in the drag mode's direction | No handles |
  | Long press, then drag | Not used | What the drag mode says |
  | Click or tap | Open the task | Open the task |

  - The handle appears on a node on hover and on keyboard focus, and is at least 24 px (WCAG 2.2). Shift is used because Alt and Super drags move windows on Linux desktops.
  - Moving is only possible in Clusters, since Steps places every node itself. As in Obsidian's graph, a moved node isn't pinned: its neighbours follow it, and the picture resettles when it's let go.
- A drag mode in the header sets what a link drag does. It starts as Add postrequisite and is remembered per device. More modes may be added later.
  - **Add postrequisite**: dropping on another task makes that task a postrequisite of the dragged one.
  - **Add prerequisite**: dropping on another task makes that task a prerequisite of the dragged one.
  - **Move** (phones only, Clusters only): a long press then drag moves the node. On desktop, dragging a node's body always moves it, so the mode isn't needed there.
- Links made by dragging follow the same rules as anywhere else, and rejections are explained (see [Link tasks](../dependencies/link-tasks.md)).
- Keyboard: with a node focused, L links it to a task chosen by search, following the drag mode's direction. There's no keyboard move, since moves are temporary. Exact keys to be settled with [Keyboard shortcuts](../app/keyboard-shortcuts.md).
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
- When the user drags the handle of "Buy paint" onto "Paint fence"
- Then "Buy paint" is a prerequisite of "Paint fence"

### Link by dragging, adding a prerequisite

- Given "Buy paint" and "Paint fence" are shown and not linked, and the drag mode is "Add prerequisite"
- When the user drags the handle of "Paint fence" onto "Buy paint"
- Then "Buy paint" is a prerequisite of "Paint fence"

### Shift-drag links on desktop

- Given the drag mode is "Add postrequisite"
- When the user holds Shift and drags the body of "Buy paint" onto "Paint fence"
- Then "Buy paint" is a prerequisite of "Paint fence"

### Move a node on desktop

- Given the Clusters layout on desktop, in any drag mode
- When the user drags the body of "Buy paint" to an empty spot and lets go
- Then no link is made, and the picture resettles around "Buy paint"

### Move a node on a phone

- Given the Clusters layout on a phone, and the drag mode is "Move"
- When the user long-presses "Buy paint" and drags it to an empty spot
- Then no link is made, and the picture resettles around "Buy paint"

### Link on a phone

- Given a phone, and the drag mode is "Add postrequisite"
- When the user long-presses "Buy paint" and drags it onto "Paint fence"
- Then "Buy paint" is a prerequisite of "Paint fence"

### A drag on a phone pans

- Given a phone, in any drag mode
- When the user drags across the graph without a long press, starting on a node
- Then the view pans, and no node moves or links

### Dragging a node in Steps pans

- Given the Steps layout on desktop
- When the user drags the body of "Buy paint"
- Then the view pans, and no node moves or links

### Dragging follows the link rules

- Given "A" before "B", and the drag mode is "Add postrequisite"
- When the user drags "B" onto "A"
- Then no link is made, and the user is told it would create a cycle

### Show redundant links

- Given "A" before "B" before "C", and a redundant link "A" before "C"
- Then the "A" to "C" link is not drawn
- And when the user turns on redundant links, it is drawn, marked as redundant
