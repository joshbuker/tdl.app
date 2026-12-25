import { newId, type Id, type Task } from '@tdl/domain';

const LIST_ID = newId();

export const task = (title: string, extra: { notes?: string; done?: boolean } = {}): Task => ({
  id: newId(),
  listId: LIST_ID,
  title,
  notes: extra.notes ?? '',
  completedAt: extra.done === true ? '2026-12-20T10:00:00.000Z' : null,
  schedule: null,
  duration: null,
  deadline: null,
  prioritizeDate: null,
  recurrence: null,
  occurrence: null,
  outcome: null,
});

export const tasksOf = (...tasks: Task[]): Map<Id, Task> => new Map(tasks.map((t) => [t.id, t]));

/** An `idle` that runs nothing until `flush`. */
export class ManualIdle {
  private readonly queue: (() => void)[] = [];
  readonly idle = (fn: () => void): void => {
    this.queue.push(fn);
  };

  get waiting(): number {
    return this.queue.length;
  }

  /** Runs queued steps (and the ones they queue) until none is left; returns the slowest step's time. */
  flush(): number {
    let slowest = 0;
    for (let fn = this.queue.shift(); fn !== undefined; fn = this.queue.shift()) {
      const start = performance.now();
      fn();
      slowest = Math.max(slowest, performance.now() - start);
    }
    return slowest;
  }
}
