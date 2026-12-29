// What a task's dates imply through the dependency graph: implied deadlines and prioritize dates,
// overdue, high priority, and prerequisites scheduled after their task. Computed, never stored.
import type { Id, Link, Task } from './model.ts';
import { durationMs, endOfDay, parseDateValue, parseDuration, startOfDay, type DateValue } from './dates.ts';
import { openLinkTest } from './graph/analysis.ts';
import type { Graph } from './graph/graph.ts';

/** A date passed down the graph, and the directly blocked task it came through. */
export interface Implied {
  value: DateValue;
  fromTaskId: Id;
}

export interface TaskDates {
  deadline: DateValue | null; // own
  /** Only when earlier than the own deadline (or there is none). */
  impliedDeadline: Implied | null;
  effectiveDeadline: DateValue | null;
  prioritizeDate: DateValue | null;
  impliedPrioritizeDate: Implied | null;
  effectivePrioritizeDate: DateValue | null;
  overdue: boolean;
  highPriority: boolean;
  /** Incomplete prerequisites (any link kind) scheduled after this task, by title. */
  scheduledAfter: Id[];
}

export interface DateContext {
  timeZone: string;
  now: Temporal.Instant;
}

/** A value with the moment (epoch ms) it is compared by. */
interface Bounded {
  value: DateValue;
  ms: number;
}

interface TaskRecord {
  task: Task;
  deadline: Bounded | null;
  priority: Bounded | null;
  durationMs: number;
  durationDays: number | null; // whole days entered as `PnD`
  effDeadline: Bounded | null;
  effPriority: Bounded | null;
  impliedDeadline: (Bounded & { fromTaskId: Id }) | null;
  impliedPriority: (Bounded & { fromTaskId: Id }) | null;
}

/** The moments (epoch ms) dates are compared by, in one zone. */
export interface DateMoments {
  /** A deadline: without a time, the end of its day. */
  deadline(v: DateValue): number;
  /** A prioritize date or a schedule: without a time, the start of its day. */
  start(v: DateValue): number;
}

export function dateMoments(zone: string): DateMoments {
  // Cached per date: zone rules make these the costly part.
  const startMs = new Map<string, number>();
  const endMs = new Map<string, number>();
  const startOf = (d: Temporal.PlainDate) => {
    const key = d.toString();
    let ms = startMs.get(key);
    if (ms === undefined) startMs.set(key, (ms = startOfDay(d, zone).epochMilliseconds));
    return ms;
  };
  const endOf = (d: Temporal.PlainDate) => {
    const key = d.toString();
    let ms = endMs.get(key);
    if (ms === undefined) endMs.set(key, (ms = endOfDay(d, zone).epochMilliseconds));
    return ms;
  };
  return {
    deadline: (v) => (v.kind === 'date' ? endOf(v.date) : v.at.epochMilliseconds),
    start: (v) => (v.kind === 'date' ? startOf(v.date) : v.at.epochMilliseconds),
  };
}

/** Dates for every task in the graph (the user's visible graph). */
export function taskDates(g: Graph, ctx: DateContext): Map<Id, TaskDates> {
  const { timeZone: zone } = ctx;
  const nowMs = ctx.now.epochMilliseconds;

  const moments = dateMoments(zone);
  const deadlineBound = (v: DateValue): Bounded => ({ value: v, ms: moments.deadline(v) });
  const startBound = (v: DateValue): Bounded => ({ value: v, ms: moments.start(v) });
  const dayOfMs = (ms: number) => Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(zone).toPlainDate();

  const read = (text: string | null): DateValue | null => (text === null ? null : parseDateValue(text));

  const records = new Map<Id, TaskRecord>();
  for (const task of g.tasks.values()) {
    const deadline = read(task.deadline);
    const priority = read(task.prioritizeDate);
    const duration = task.duration === null ? null : parseDuration(task.duration);
    const own = deadline === null ? null : deadlineBound(deadline);
    const ownPriority = priority === null ? null : startBound(priority);
    records.set(task.id, {
      task,
      deadline: own,
      priority: ownPriority,
      durationMs: duration === null ? 0 : durationMs(duration),
      durationDays: duration !== null && duration.days > 0 ? duration.days : null,
      effDeadline: own,
      effPriority: ownPriority,
      impliedDeadline: null,
      impliedPriority: null,
    });
  }

  /** `value` minus the blocked task's duration, as a deadline for what it waits on. */
  const minusDuration = (from: TaskRecord, eff: Bounded): Bounded => {
    if (from.durationMs === 0) return eff;
    const v = eff.value;
    if (v.kind === 'dateTime') return deadlineBound({ kind: 'dateTime', at: v.at.subtract({ milliseconds: from.durationMs }) });
    if (from.durationDays !== null) return deadlineBound({ kind: 'date', date: v.date.subtract({ days: from.durationDays }) });
    // Hours and minutes come off the end of the day; a result at midnight belongs to the day before.
    return deadlineBound({ kind: 'date', date: dayOfMs(eff.ms - from.durationMs - 1) });
  };

  // Loop links count as absent. Only hard links between incomplete tasks pass dates on.
  const isOpen = openLinkTest(g);
  const passes = (l: Link): boolean => l.kind === 'hard' && isOpen(l);

  // Postrequisites first, iteratively: a task is ready once every task it blocks is done.
  const waiting = new Map<Id, number>();
  const ready: Id[] = [];
  for (const [id, r] of records) {
    if (r.task.completedAt !== null) continue;
    const n = (g.outgoing.get(id) ?? []).filter(passes).length;
    waiting.set(id, n);
    if (n === 0) ready.push(id);
  }
  while (ready.length > 0) {
    const id = ready.pop() as Id;
    const r = records.get(id) as TaskRecord;
    for (const l of g.outgoing.get(id) ?? []) {
      if (!passes(l)) continue;
      const post = records.get(l.postrequisiteId) as TaskRecord;
      if (post.effDeadline !== null) {
        const cand = minusDuration(post, post.effDeadline);
        const best = r.impliedDeadline;
        if (best === null || cand.ms < best.ms || (cand.ms === best.ms && l.postrequisiteId < best.fromTaskId)) {
          r.impliedDeadline = { ...cand, fromTaskId: l.postrequisiteId };
        }
      }
      if (post.effPriority !== null) {
        const best = r.impliedPriority;
        if (best === null || post.effPriority.ms < best.ms || (post.effPriority.ms === best.ms && l.postrequisiteId < best.fromTaskId)) {
          r.impliedPriority = { ...post.effPriority, fromTaskId: l.postrequisiteId };
        }
      }
    }
    // The own value wins a tie; an implied one counts only when strictly earlier.
    if (r.impliedDeadline !== null && (r.deadline === null || r.impliedDeadline.ms < r.deadline.ms)) r.effDeadline = r.impliedDeadline;
    else r.impliedDeadline = null;
    if (r.impliedPriority !== null && (r.priority === null || r.impliedPriority.ms < r.priority.ms)) r.effPriority = r.impliedPriority;
    else r.impliedPriority = null;
    for (const l of g.incoming.get(id) ?? []) {
      if (!passes(l)) continue;
      const left = (waiting.get(l.prerequisiteId) as number) - 1;
      waiting.set(l.prerequisiteId, left);
      if (left === 0) ready.push(l.prerequisiteId);
    }
  }

  /** Whether the prerequisite's earliest moment is after the task's, on another day unless both have times. */
  const scheduledLater = (pre: DateValue, post: DateValue): boolean => {
    if (moments.start(pre) <= moments.start(post)) return false;
    if (pre.kind === 'dateTime' && post.kind === 'dateTime') return true;
    const day = (v: DateValue) => (v.kind === 'date' ? v.date : v.at.withTimeZone(zone).toPlainDate());
    return !day(pre).equals(day(post));
  };

  const result = new Map<Id, TaskDates>();
  for (const [id, r] of records) {
    const incomplete = r.task.completedAt === null;
    const scheduledAfter: Task[] = [];
    const schedule = incomplete ? read(r.task.schedule) : null;
    if (schedule !== null) {
      for (const l of g.incoming.get(id) ?? []) {
        const pre = (records.get(l.prerequisiteId) as TaskRecord).task;
        const preSchedule = pre.completedAt === null ? read(pre.schedule) : null;
        if (preSchedule !== null && scheduledLater(preSchedule, schedule)) scheduledAfter.push(pre);
      }
      scheduledAfter.sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
    result.set(id, {
      deadline: r.deadline?.value ?? null,
      impliedDeadline: r.impliedDeadline === null ? null : { value: r.impliedDeadline.value, fromTaskId: r.impliedDeadline.fromTaskId },
      effectiveDeadline: r.effDeadline?.value ?? null,
      prioritizeDate: r.priority?.value ?? null,
      impliedPrioritizeDate: r.impliedPriority === null ? null : { value: r.impliedPriority.value, fromTaskId: r.impliedPriority.fromTaskId },
      effectivePrioritizeDate: r.effPriority?.value ?? null,
      overdue: incomplete && r.effDeadline !== null && r.effDeadline.ms <= nowMs,
      highPriority: incomplete && r.effPriority !== null && r.effPriority.ms <= nowMs,
      scheduledAfter: scheduledAfter.map((t) => t.id),
    });
  }
  return result;
}
