import type { UndoController } from '@tdl/app-core';
import { can, type Id, type OccurrenceContext, type Validated } from '@tdl/domain';
import { accessData, type EditOptions, type Replica } from '@tdl/sync';
import { notices } from '../shell/notices.ts';

// The flag on a recurring task that merged changes linked anyway (Recurring tasks spec): its
// links are ignored, and the user can remove them or stop it repeating. Each is one held action.

/** The links of `taskId` in device state (the Trash's don't count) that `userId` may remove. */
function removableLinks(replica: Replica, userId: Id, taskId: Id): Id[] {
  const state = replica.state();
  const access = accessData(state);
  return [...state.links.values()]
    .filter((l) => l.prerequisiteId === taskId || l.postrequisiteId === taskId)
    .filter(
      (l) =>
        can(access, userId, 'edit', l.prerequisiteId) &&
        can(access, userId, 'edit', l.postrequisiteId),
    )
    .map((l) => l.id);
}

/** "Remove links": every link of the task the user may remove, as one held action. */
export async function removeLinksOf(
  undo: UndoController,
  replica: Replica,
  userId: Id,
  taskId: Id,
): Promise<Validated<void>> {
  const ids = removableLinks(replica, userId, taskId);
  if (ids.length === 0) return { ok: true, value: undefined };
  let action: EditOptions = {};
  const result = await undo.edit(notices.linksRemoved(ids.length), async (options) => {
    action = options;
    for (const id of ids) {
      const removed = await replica.removeLink(id, options);
      if (!removed.ok) return removed;
    }
    return { ok: true as const, value: undefined };
  });
  // Some links were removed before one failed: cancel it, so none of it happens.
  const held = undo.held();
  if (!result.ok && held?.kind === 'edit' && held.action === action.action) await undo.undo();
  return result;
}

/** "Stop repeating": clears the task's recurrence, held. Clearing needs no date, only the signature's context. */
export function stopRepeating(
  undo: UndoController,
  replica: Replica,
  taskId: Id,
  title: string,
  ctx: OccurrenceContext,
): Promise<Validated<void>> {
  return undo.edit(notices.repeatStopped(title), (options) =>
    replica.setRecurrence(taskId, null, ctx, options),
  );
}
