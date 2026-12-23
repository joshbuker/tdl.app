import { newId, type Id, type Task } from '@tdl/domain';

const LIST_ID = newId();

export const task = (title: string, extra: { notes?: string; done?: boolean } = {}): Task => ({
  id: newId(),
  listId: LIST_ID,
  title,
  notes: extra.notes ?? '',
  completedAt: extra.done === true ? '2026-12-20T10:00:00.000Z' : null,
});

export const tasksOf = (...tasks: Task[]): Map<Id, Task> => new Map(tasks.map((t) => [t.id, t]));
