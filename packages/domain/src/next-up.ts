import { findLoops } from './graph/analysis.ts';
import { prerequisitesOf, type Graph } from './graph/graph.ts';
import type { Id, Task } from './model.ts';

/**
 * Tasks the user can work on now: incomplete, not in a loop, and with every hard prerequisite
 * completed. Soft prerequisites never block, and prerequisites hidden from the user (absent
 * from `g`) don't exist here.
 */
export function nextUpTaskIds(g: Graph): Set<Id> {
  const inLoop = new Set(findLoops(g).flatMap((loop) => loop.taskIds));
  const result = new Set<Id>();
  for (const t of g.tasks.values()) {
    if (t.completedAt !== null || inLoop.has(t.id)) continue;
    const blocked = prerequisitesOf(g, t.id).some(
      (l) => l.kind === 'hard' && g.tasks.get(l.prerequisiteId)?.completedAt === null,
    );
    if (!blocked) result.add(t.id);
  }
  return result;
}

/** Whether an incomplete task waits on another, or is in a loop: it isn't among the next-up ones. */
export function isBlocked(task: Pick<Task, 'id' | 'completedAt'>, nextUp: ReadonlySet<Id>): boolean {
  return task.completedAt === null && !nextUp.has(task.id);
}

/** How many of each list's tasks are next up (the count beside each list); lists with none are absent. */
export function nextUpCountByList(g: Graph): Map<Id, number> {
  const counts = new Map<Id, number>();
  for (const id of nextUpTaskIds(g)) {
    const listId = g.tasks.get(id)?.listId;
    if (listId !== undefined) counts.set(listId, (counts.get(listId) ?? 0) + 1);
  }
  return counts;
}
