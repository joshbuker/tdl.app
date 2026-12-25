import { can, visibleTaskIds, type AccessData } from './access/resolver.ts';
import { buildGraph, type Graph } from './graph/graph.ts';
import { checkNewLink } from './graph/link-rules.ts';
import type { Id, Link, Task } from './model.ts';
import { withTrashedAsCompleted } from './trash.ts';

/**
 * The graph one user sees: only tasks visible to them, so hidden tasks and their links vanish
 * (docs/design-decisions/visibility-scoped-graph.md).
 */
export function userGraph(
  data: AccessData,
  tasks: Iterable<Task>,
  links: Iterable<Link>,
  userId: Id,
  options?: { keepRecurringLinks?: boolean },
): Graph {
  const visible = visibleTaskIds(data, userId);
  const seen: Task[] = [];
  for (const t of tasks) {
    if (visible.has(t.id)) seen.push(t);
  }
  return buildGraph(seen, links, options);
}

/** Trashed tasks and the links with a trashed end, which still count in the cycle check. */
export interface TrashedGraph {
  tasks: Iterable<Task>;
  links: Iterable<Link>;
}

const noTrash: TrashedGraph = { tasks: [], links: [] };

/**
 * `checkNewLink` for one user, on their own graph. A task they can't see is refused as
 * not editable, the same as one they can only view, so a rejection never reveals hidden tasks.
 * Trashed tasks and their links count, the tasks as completed (docs/features/tasks/delete-task.md),
 * so restoring a task never closes a cycle.
 */
export function checkNewLinkFor(
  data: AccessData,
  tasks: Iterable<Task>,
  links: Iterable<Link>,
  userId: Id,
  prerequisiteId: Id,
  postrequisiteId: Id,
  trashed: TrashedGraph = noTrash,
): ReturnType<typeof checkNewLink> {
  return linkCheckerFor(data, tasks, links, userId, trashed)(prerequisiteId, postrequisiteId);
}

/**
 * `checkNewLinkFor` for many possible links at once (e.g. every task a search found), with the
 * user's graph built only once.
 */
export function linkCheckerFor(
  data: AccessData,
  tasks: Iterable<Task>,
  links: Iterable<Link>,
  userId: Id,
  trashed: TrashedGraph = noTrash,
): (prerequisiteId: Id, postrequisiteId: Id) => ReturnType<typeof checkNewLink> {
  const g = userGraph(data, withTrashedAsCompleted(tasks, trashed.tasks), [...links, ...trashed.links], userId, {
    keepRecurringLinks: true,
  });
  return (prerequisiteId, postrequisiteId) =>
    checkNewLink(g, prerequisiteId, postrequisiteId, (id) => can(data, userId, 'edit', id));
}
