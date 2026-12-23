import type { Id } from '../model.ts';
import { nextUpTaskIds } from '../next-up.ts';
import { prerequisitesOf, type Graph } from './graph.ts';

/** How far a task's prerequisites have got (Edit a task spec). */
export interface Progress {
  /** Every prerequisite, directly or through others, each counted once. */
  total: number;
  done: number;
  /** How many of the open ones are next up. */
  nextUp: number;
}

/**
 * The progress of every prerequisite of `taskId`, directly or through others, hard or soft.
 * `g` is the user's graph, so only tasks they can see count. The task itself never counts, even
 * in a loop. `nextUp` can be passed when the caller already has `nextUpTaskIds(g)`.
 */
export function prerequisiteProgress(g: Graph, taskId: Id, nextUp: ReadonlySet<Id> = nextUpTaskIds(g)): Progress {
  const seen = new Set<Id>([taskId]);
  const stack = [taskId];
  const progress: Progress = { total: 0, done: 0, nextUp: 0 };
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    for (const l of prerequisitesOf(g, id)) {
      const pre = l.prerequisiteId;
      if (seen.has(pre)) continue;
      seen.add(pre);
      stack.push(pre);
      progress.total += 1;
      if (g.tasks.get(pre)?.completedAt != null) progress.done += 1;
      else if (nextUp.has(pre)) progress.nextUp += 1;
    }
  }
  return progress;
}

/** The incomplete tasks linked as hard prerequisites of `taskId` directly, each once. */
export function openHardPrerequisites(g: Graph, taskId: Id): Id[] {
  const open = prerequisitesOf(g, taskId)
    .filter((l) => l.kind === 'hard' && g.tasks.get(l.prerequisiteId)?.completedAt === null)
    .map((l) => l.prerequisiteId);
  return [...new Set(open)];
}
