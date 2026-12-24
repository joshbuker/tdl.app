# Priority

Status: Proposed
Release: v2
Related: [Prioritize date](../scheduling/prioritize-date.md), [Filtering and sorting](../views/filtering-and-sorting.md), [Natural-language entry](../tasks/natural-language-entry.md)

## Summary

A task can have a manual priority from p1 (highest) to p4 (lowest), shown by color.

## Design intent

#1 and #2 had priorities, and earlier notes (Todoist features we like, the Backlog, Kurt's feature list) all wanted Todoist-style p1 to p4. Computed signals (prioritize date, deadlines, how many tasks a task blocks) say what is urgent, but not what the user simply cares about more.

Priority is optional, and "not set" is different from p4, so a task the user hasn't judged yet isn't mistaken for a low-priority one (from the Backlog's "not set vs none"). If everything is p1, nothing is, so priority is a sort and filter, not something that blocks or reorders the graph.

## Rules

- A task's priority is p1, p2, p3, p4, or not set. New tasks have no priority set.
- Each level has its own color and shows its label (p1 to p4), so it doesn't rely on color alone. Tasks with no priority set show neither.
- Priority is set with a picker in task detail and the create dialog. It can also be typed as `p1` to `p4` in a new task's title (see [Natural-language entry](../tasks/natural-language-entry.md)).
- Tasks can be filtered and sorted by priority. When sorting, tasks with no priority set come after p4.
- Priority is the same for everyone with access to the task (see [Sharing](../app/sharing.md)).
- Priority is separate from the computed "High priority" flag of a passed [prioritize date](../scheduling/prioritize-date.md). Neither changes the other.

## Scenarios

### Set a priority

- When the user sets the priority of "Call plumber" to p1
- Then "Call plumber" has priority p1 and shows its color and the label p1

### No priority by default

- When the user creates "Buy milk"
- Then "Buy milk" has no priority set

### Sort by priority

- Given "A" is p2, "B" has no priority, and "C" is p1
- When the user sorts by priority
- Then the order is "C", "A", "B"

### Filter by priority

- Given "A" is p1 and "B" is p3
- When the user filters for p1
- Then only "A" is shown

## Open questions

- **Benched by the author on 2026-12-23**, while building dates (plan 2): see whether deadlines, implied deadlines, the prioritize date and its "High priority" flag are enough without manual levels. Moved to v2 until decided. Options:
  - **Bring it back into v1**, in a later plan (e.g. plan 4, Organising, with the other filters and sorts).
  - **Keep it in v2.**
  - **Drop it**, and delete this spec.
- Places that mention priority and follow this decision: typing `p1` to `p4` ([Natural-language entry](../tasks/natural-language-entry.md)), the priority quick filter and sort ([Filtering and sorting](../views/filtering-and-sorting.md)), the create dialog's priority chip ([Create a task](../tasks/create-task.md)), task detail's priority attribute (screen map), export ([Import and export](../app/import-export.md)), and the [Auto-scheduler](../scheduling/auto-scheduler.md) and [Voice capture](../tasks/voice-capture.md) (both v2).

