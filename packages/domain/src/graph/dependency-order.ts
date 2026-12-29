import type { Id, Link } from '../model.ts';
import type { Graph } from './graph.ts';

/**
 * Puts tasks, given in the order wanted, so that none comes before a task it waits for: of those
 * whose prerequisites are all placed, the first given is next. `isOpen` says which links count, and
 * those must not form a loop (`openLinkTest`). A prerequisite that isn't among the tasks given
 * still makes what is behind it wait for what is before it.
 *
 * Made once for a graph, then used for each group of tasks to order, of which there can be many.
 */
export function dependencyOrder(g: Graph, isOpen: (l: Link) => boolean): <T extends { id: Id }>(tasks: readonly T[]) => T[] {
  // Tasks as numbers, for speed: many small groups can each reach much of a big graph.
  const numbers = new Map([...g.tasks.keys()].map((id, n) => [id, n]));
  const numberOf = (id: Id) => numbers.get(id) as number;
  const before: number[][] = Array.from(numbers, () => []);
  const after: number[][] = Array.from(numbers, () => []);
  for (const l of g.links.values()) {
    if (!isOpen(l)) continue;
    before[numberOf(l.postrequisiteId)]?.push(numberOf(l.prerequisiteId));
    after[numberOf(l.prerequisiteId)]?.push(numberOf(l.postrequisiteId));
  }
  const depth = depths(before, after);

  // About each task, for the group being ordered.
  /** The last group that the task mattered to, so nothing needs clearing between groups. */
  const mattersTo = new Uint32Array(numbers.size);
  /** Its place in the group as given, or -1 if it isn't in the group. */
  const rank = new Int32Array(numbers.size);
  /** How many links it still waits for. */
  const waits = new Uint32Array(numbers.size);
  let group = 0;

  return (tasks) => {
    group++;
    const members = tasks.map((t) => numberOf(t.id));
    const shallowest = members.reduce((least, n) => Math.min(least, depth[n] as number), Infinity);
    members.forEach((n, i) => {
      mattersTo[n] = group;
      rank[n] = i;
    });
    // The group, and what its tasks wait for. Grows while it is walked.
    const needed = [...members];
    for (const n of needed) {
      let count = 0;
      for (const p of before[n] as number[]) {
        if (mattersTo[p] !== group) {
          // No task of the group is before a task this shallow.
          if ((depth[p] as number) <= shallowest) continue;
          mattersTo[p] = group;
          rank[p] = -1;
          needed.push(p);
        }
        count++;
      }
      waits[n] = count;
    }

    const placed: (typeof tasks)[number][] = [];
    /** Ready tasks of the group, by rank. */
    const ready: number[] = [];
    /** Ready tasks outside it. They take no place, so they go first: they may make others ready. */
    const outside: number[] = [];
    const makeReady = (n: number) => {
      const r = rank[n] as number;
      if (r === -1) outside.push(n);
      else pushLeast(ready, r);
    };
    /** Takes a ready task as done, which may make others ready. */
    const walk = (n: number) => {
      for (const next of after[n] as number[]) {
        if (mattersTo[next] !== group) continue;
        const left = (waits[next] as number) - 1;
        waits[next] = left;
        if (left === 0) makeReady(next);
      }
    };
    for (const n of needed) if (waits[n] === 0) makeReady(n);
    for (;;) {
      for (let n = outside.pop(); n !== undefined; n = outside.pop()) walk(n);
      const r = popLeast(ready);
      if (r === undefined) return placed;
      placed.push(tasks[r] as (typeof tasks)[number]);
      walk(members[r] as number);
    }
  };
}

/** How many links the longest way to each task has. A task only waits for tasks less deep than itself. */
function depths(before: readonly number[][], after: readonly number[][]): number[] {
  const depth = before.map(() => 0);
  const waits = before.map((links) => links.length);
  // Grows while it is walked.
  const ready = [...waits.keys()].filter((n) => waits[n] === 0);
  for (const n of ready) {
    for (const next of after[n] as number[]) {
      depth[next] = Math.max(depth[next] as number, (depth[n] as number) + 1);
      waits[next] = (waits[next] as number) - 1;
      if (waits[next] === 0) ready.push(next);
    }
  }
  return depth;
}

// A binary heap: the numbers at 2i + 1 and 2i + 2 are never less than the one at i.

function pushLeast(heap: number[], value: number): void {
  let i = heap.length;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if ((heap[parent] as number) <= value) break;
    heap[i] = heap[parent] as number;
    i = parent;
  }
  heap[i] = value;
}

function popLeast(heap: number[]): number | undefined {
  const least = heap[0];
  const last = heap.pop();
  if (last === undefined || heap.length === 0) return least;
  let i = 0;
  for (;;) {
    let child = 2 * i + 1;
    if (child + 1 < heap.length && (heap[child + 1] as number) < (heap[child] as number)) child++;
    if (child >= heap.length || (heap[child] as number) >= last) break;
    heap[i] = heap[child] as number;
    i = child;
  }
  heap[i] = last;
  return least;
}
