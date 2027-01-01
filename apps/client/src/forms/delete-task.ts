import type { UndoController } from '@tdl/app-core';
import type { Id, Validated } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { notices } from '../shell/notices.ts';

/** Moves a task to the Trash without asking, held with an Undo notice (Delete a task spec). */
export function deleteTask(
  undo: UndoController,
  replica: Replica,
  taskId: Id,
): Promise<Validated<void>> {
  const title = replica.state().tasks.get(taskId)?.title ?? '';
  return undo.edit(notices.taskDeleted(title), (options) => replica.trashTask(taskId, options));
}
