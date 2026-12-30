import type { Id, Task } from './model.ts';

/** Each task's value is worked out once, and only if it is asked for at all. */
export function once<T extends Task, V extends number | string | null>(read: (task: T) => V): (task: T) => V {
  const values = new Map<Id, V>();
  return (task) => {
    let value = values.get(task.id);
    if (value === undefined) values.set(task.id, (value = read(task)));
    return value;
  };
}
