import type { Grant, Id, Link, List, Task } from '../src/model.ts';

/** An incomplete task in list 'L', titled with its ID. */
export function task(id: Id, opts: Partial<Task> = {}): Task {
  return { id, listId: 'L', title: id, notes: '', completedAt: null, schedule: null, duration: null, deadline: null, prioritizeDate: null, recurrence: null, occurrence: null, outcome: null, ...opts };
}

/** A completed task. */
export function done(id: Id, opts: Partial<Task> = {}): Task {
  return task(id, { completedAt: '2026-01-01T00:00:00Z', ...opts });
}

/** A hard link from `pre` to `post`, with ID `pre->post`. */
export function link(pre: Id, post: Id, opts: Partial<Link> = {}): Link {
  return { id: `${pre}->${post}`, prerequisiteId: pre, postrequisiteId: post, kind: 'hard', reason: '', ...opts };
}

/** Tasks t0 … t(n-1) and links t0→t1→…→t(n-1). */
export function chain(n: number): { tasks: Task[]; links: Link[] } {
  const tasks = Array.from({ length: n }, (_, i) => task(`t${String(i)}`));
  const links = tasks.slice(1).map((t, i) => link(`t${String(i)}`, t.id));
  return { tasks, links };
}

/** A list owned by `ownerId`, titled with its ID. */
export function list(id: Id, ownerId: Id, opts: Partial<List> = {}): List {
  return { id, ownerId, title: id, color: '', icon: '', editorsCanShare: false, ...opts };
}

/** A grant of `role` to `userId` on a list or task, with ID `userId:kind:id`. */
export function grant(userId: Id, kind: 'list' | 'task', id: Id, role: Grant['role'] = 'editor'): Grant {
  return { id: `${userId}:${kind}:${id}`, userId, target: { kind, id }, role };
}

/** A task with a creation time. */
export function created(id: Id, createdAt: string, opts: Partial<Task> = {}): Task & { createdAt: string } {
  return { ...task(id, opts), createdAt };
}

/** Deterministic pseudo-random numbers in [0, 1) (mulberry32). */
export function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 30 layers of 100 tasks. Each task after the first layer gets two prerequisites from the
 * previous three layers, so links only point to later layers: acyclic, with ~5,800 links.
 */
export function layeredDag(): { tasks: Task[]; links: Link[]; first: string; last: string } {
  const layers = 30;
  const width = 100;
  const rand = random(42);
  const id = (layer: number, i: number) => `L${String(layer)}-${String(i)}`;
  const tasks: Task[] = [];
  const links: Link[] = [];
  for (let layer = 0; layer < layers; layer++) {
    for (let i = 0; i < width; i++) {
      tasks.push(task(id(layer, i)));
      if (layer === 0) continue;
      const pres = new Set<string>();
      while (pres.size < 2) {
        const from = Math.max(0, layer - 1 - Math.floor(rand() * 3));
        pres.add(id(from, Math.floor(rand() * width)));
      }
      for (const pre of pres) links.push(link(pre, id(layer, i)));
    }
  }
  return { tasks, links, first: id(0, 0), last: id(layers - 1, width - 1) };
}
