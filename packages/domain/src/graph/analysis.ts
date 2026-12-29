import type { Id, Link } from '../model.ts';
import { buildGraph, type Graph } from './graph.ts';
import { componentDepths, stronglyConnectedComponents } from './components.ts';
import { searchPath } from './paths.ts';

/**
 * Links already implied by a longer path through incomplete tasks. They're kept and flagged,
 * never removed without the user asking. A second link for the same pair isn't a longer path.
 * While a loop is flagged, its links count as absent (visibility-scoped-graph.md): they're
 * never redundant, and paths through them don't make other links redundant.
 */
export function redundantLinkIds(g: Graph): Set<Id> {
  const loopLinks = new Set(findLoops(g).flatMap((loop) => loop.linkIds));
  const acyclic = buildGraph(
    g.tasks.values(),
    [...g.links.values()].filter((l) => !loopLinks.has(l.id)),
  );
  const { component, depth } = componentDepths(acyclic);
  const depthOf = (id: Id) => depth[component.get(id) as number] as number;
  const redundant = new Set<Id>();
  for (const l of acyclic.links.values()) {
    const opts = { intermediates: 'incomplete', minLinks: 2, excludeLinkId: l.id } as const;
    // Without loop links the graph is acyclic, so only tasks shallower than the target can reach it.
    const targetDepth = depthOf(l.postrequisiteId);
    const mayReach = (id: Id) => depthOf(id) < targetDepth;
    if (searchPath(acyclic, l.prerequisiteId, l.postrequisiteId, opts, mayReach)) redundant.add(l.id);
  }
  return redundant;
}

/** Tasks that block each other in a cycle, and the links between them. */
export interface Loop {
  taskIds: Id[];
  linkIds: Id[];
}

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Cycles in the graph (strongly connected components of more than one task), which can form
 * when links are added on different devices or by users who can't see each other's tasks.
 * Results are sorted.
 */
export function findLoops(g: Graph): Loop[] {
  return stronglyConnectedComponents(g)
    .filter((taskIds) => taskIds.length > 1)
    .map((taskIds) => {
      const members = new Set(taskIds);
      const linkIds = taskIds.flatMap((id) =>
        (g.outgoing.get(id) ?? []).filter((l) => members.has(l.postrequisiteId)).map((l) => l.id),
      );
      return { taskIds: taskIds.sort(byCodeUnit), linkIds: linkIds.sort(byCodeUnit) };
    })
    .sort((a, b) => byCodeUnit(a.taskIds[0] as Id, b.taskIds[0] as Id));
}

/** Whether a link of the graph is between two incomplete tasks and not part of a loop: those are the ones that order work still to do. */
export function openLinkTest(g: Graph): (l: Link) => boolean {
  const loopLinks = new Set(findLoops(g).flatMap((loop) => loop.linkIds));
  const open = (id: Id) => g.tasks.get(id)?.completedAt === null;
  return (l) => !loopLinks.has(l.id) && open(l.prerequisiteId) && open(l.postrequisiteId);
}
