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
- Two layouts, switched by a Clusters | Steps toggle in the header; each preset remembers its layout along with its page. Wireframe: [graph layouts](../../superpowers/specs/wireframes/2026-12-15-graph-layouts.html).
  - **Clusters**, free-floating as in #3 (force-directed): nodes push apart, links pull together, and the picture settles into clusters.
  - **Steps**, in columns left to right: a task's column is one more than the furthest-right column among its incomplete shown prerequisites, and a task with none is in column 1 (so column 1 holds the roots, as in the tree, including tasks in a flagged loop). Completed tasks don't count. Order within a column is chosen to reduce crossing arrows. On phones the columns scroll sideways.
- Arrows point from prerequisite to postrequisite.
- Node size reflects how many incomplete tasks it blocks in total, counting tasks outside the filter too, so a bottleneck looks the same under any preset.
- Completed, next-up and blocked tasks look different.
- Clicking a node opens the task.
- Dragging from one node to another makes the first a prerequisite of the second. The same rules apply as anywhere else, and rejections are explained (see [Link tasks](../dependencies/link-tasks.md)).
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

### Link by dragging

- Given "Buy paint" and "Paint fence" are shown and not linked
- When the user drags from "Buy paint" to "Paint fence"
- Then "Buy paint" is a prerequisite of "Paint fence"

### Dragging follows the link rules

- Given "A" before "B"
- When the user drags from "B" to "A"
- Then no link is made, and the user is told it would create a cycle

### Show redundant links

- Given "A" before "B" before "C", and a redundant link "A" before "C"
- Then the "A" to "C" link is not drawn
- And when the user turns on redundant links, it is drawn, marked as redundant

## Open questions

- **What dragging from a node does** in the Clusters layout, where dragging could mean moving the node or linking it. Options: drag moves and long-press then drag links; drag links and nodes can't be moved; a Link mode toggle in the header; or drag from a handle on the node's edge to link.
