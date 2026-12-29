// The order of a preset's tasks (Filtering and sorting): each sort breaks the ties of those before
// it. The one place that decides it, for every page.
import { dayOf, parseDateValue, startOfDay } from './dates.ts';
import { openLinkTest } from './graph/analysis.ts';
import { dependencyOrder } from './graph/dependency-order.ts';
import type { Graph } from './graph/graph.ts';
import type { CreatedTask, Id, Link } from './model.ts';
import { dateMoments, type TaskDates } from './scheduling.ts';
import type { Sort, SortKey } from './settings.ts';

/** What the sorts read of tasks beside the tasks themselves. */
export interface SortContext {
  /** The graph the user sees: tasks the page hides still count in it. */
  graph: Graph;
  dates: ReadonlyMap<Id, TaskDates>;
  /** The account's time zone. */
  timeZone: string;
}

/** What a task is compared by, or null if it has no such value, which puts it last either way. */
type Reading = (task: CreatedTask) => number | string | null;

// One language for everyone, so tasks are in the same order on every device. 'base' ignores case and accents.
const titles = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/** Each task's value is worked out once, and only if it is compared at all. */
function once(read: Reading): Reading {
  const values = new Map<Id, ReturnType<Reading>>();
  return (task) => {
    let value = values.get(task.id);
    if (value === undefined) values.set(task.id, (value = read(task)));
    return value;
  };
}

/** Works something out when it is first needed, and only then. */
function lazy<T extends object>(make: () => T): () => T {
  let made: T | null = null;
  return () => (made ??= make());
}

/** How many incomplete tasks wait on a task through hard links, each counted once. */
interface BlockCounts {
  directly(id: Id): number;
  /** Through other incomplete tasks too. */
  total(id: Id): number;
}

function blockCounts(g: Graph, isOpen: (l: Link) => boolean): BlockCounts {
  // Tasks as numbers: counting in total walks much of a big graph again for each task.
  const ids = [...g.tasks.keys()];
  const numbers = new Map(ids.map((id, n) => [id, n]));
  const blocked = ids.map((id) => {
    const links = (g.outgoing.get(id) ?? []).filter((l) => l.kind === 'hard' && isOpen(l));
    return [...new Set(links.map((l) => numbers.get(l.postrequisiteId) as number))];
  });
  const blockedBy = (id: Id): number[] => blocked[numbers.get(id) as number] ?? [];
  /** The last walk that reached each task, so nothing needs clearing between walks. */
  const reachedIn = new Uint32Array(ids.length);
  let walk = 0;
  return {
    directly: (id) => blockedBy(id).length,
    total: (id) => {
      walk++;
      const reached: number[] = [];
      const reach = (tasks: readonly number[]) => {
        for (const n of tasks) {
          if (reachedIn[n] === walk) continue;
          reachedIn[n] = walk;
          reached.push(n);
        }
      };
      reach(blockedBy(id));
      // Grows while it is walked.
      for (const n of reached) reach(blocked[n] ?? []);
      return reached.length;
    },
  };
}

/** What each sort but dependency order compares, one after the other. */
function sortReadings({ dates, timeZone }: SortContext, blocks: () => BlockCounts): (by: Exclude<SortKey, 'dependency'>) => Reading[] {
  const moments = dateMoments(timeZone);
  /** For sorts about work still to do: completed tasks are equal by them. */
  const open = (read: Reading): Reading => (task) => (task.completedAt === null ? read(task) : null);
  const schedule = (task: CreatedTask) => (task.schedule === null ? null : parseDateValue(task.schedule));
  return (by) => {
    switch (by) {
      case 'highPriority':
        return [open((task) => (dates.get(task.id)?.highPriority === true ? 1 : 0))];
      case 'effectiveDeadline':
        return [
          open((task) => {
            const deadline = dates.get(task.id)?.effectiveDeadline ?? null;
            return deadline === null ? null : moments.deadline(deadline);
          }),
        ];
      case 'blocksDirectly':
        return [open((task) => blocks().directly(task.id))];
      case 'blocksTotal':
        return [open((task) => blocks().total(task.id))];
      case 'title':
        return [(task) => task.title];
      case 'schedule':
        // By day, then by time, so tasks without a time are the last of their day either way.
        return [
          (task) => {
            const value = schedule(task);
            // The day in the account's zone, as a number: read in UTC, where no day is skipped.
            return value === null ? null : startOfDay(dayOf(value, timeZone), 'UTC').epochMilliseconds;
          },
          (task) => {
            const value = schedule(task);
            return value?.kind === 'dateTime' ? value.at.epochMilliseconds : null;
          },
        ];
      case 'deadline':
        return [
          (task) => {
            const deadline = dates.get(task.id)?.deadline ?? null;
            return deadline === null ? null : moments.deadline(deadline);
          },
        ];
      case 'prioritizeDate':
        return [
          (task) => {
            const date = dates.get(task.id)?.prioritizeDate ?? null;
            return date === null ? null : moments.start(date);
          },
        ];
      case 'createdAt':
        return [(task) => Date.parse(task.createdAt)];
      case 'completedAt':
        return [(task) => (task.completedAt === null ? null : Date.parse(task.completedAt))];
    }
  };
}

type Comparison = (a: CreatedTask, b: CreatedTask) => number;

function comparison(read: Reading, direction: Sort['direction']): Comparison {
  const value = once(read);
  const sign = direction === 'asc' ? 1 : -1;
  return (a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : titles.compare(String(x), String(y)));
  };
}

const completedLast: Comparison = (a, b) => Number(a.completedAt !== null) - Number(b.completedAt !== null);

/** Each comparison breaks the ties of those before it. */
function inTurn(comparisons: readonly Comparison[]): Comparison {
  return (a, b) => {
    for (const compare of comparisons) {
      const result = compare(a, b);
      if (result !== 0) return result;
    }
    return 0;
  };
}

/** Splits sorted tasks into the runs that a comparison leaves equal. */
function ties(tasks: readonly CreatedTask[], compare: Comparison): CreatedTask[][] {
  const runs: CreatedTask[][] = [];
  for (const task of tasks) {
    const run = runs.at(-1);
    if (run?.[0] !== undefined && compare(run[0], task) === 0) run.push(task);
    else runs.push([task]);
  }
  return runs;
}

/**
 * Puts tasks, given in display order, in the order of the sorts, completed ones last. Ties keep the
 * order they came in. Made once per page and used for each of Upcoming's days, so what it works out
 * from the graph (loop links, links between incomplete tasks, counts) is worked out once, when
 * first needed.
 */
export function taskSorter(sorts: readonly Sort[], ctx: SortContext): (tasks: readonly CreatedTask[]) => CreatedTask[] {
  const { graph } = ctx;
  const isOpen = lazy(() => openLinkTest(graph));
  const readings = sortReadings(ctx, lazy(() => blockCounts(graph, isOpen())));
  const inDependencyOrder = lazy(() => dependencyOrder(graph, isOpen()));
  const comparisons = (some: readonly Sort[]): Comparison[] =>
    some.flatMap(({ by, direction }) => (by === 'dependency' ? [] : readings(by).map((read) => comparison(read, direction))));

  const at = sorts.findIndex(({ by }) => by === 'dependency');
  if (at === -1) {
    const compare = inTurn([completedLast, ...comparisons(sorts)]);
    return (tasks) => [...tasks].sort(compare);
  }
  // Dependency order isn't a comparison of two tasks: whether one comes first depends on the others.
  // It orders each group that the sorts before it leave equal, starting from the order of those after it.
  const before = inTurn([completedLast, ...comparisons(sorts.slice(0, at))]);
  const compare = inTurn([before, ...comparisons(sorts.slice(at + 1))]);
  return (tasks) => ties([...tasks].sort(compare), before).flatMap((group) => (group.length === 1 ? group : inDependencyOrder()(group)));
}
