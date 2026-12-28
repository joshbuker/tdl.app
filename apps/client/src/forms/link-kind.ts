import type { UndoController } from '@tdl/app-core';
import type { Id, LinkKind, Validated } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { notices } from '../shell/notices.ts';

/** The links whose kind is being stored, by replica: until it is, the state still shows the old one. */
const storing = new WeakMap<Replica, Set<Id>>();

/**
 * Makes a link hard or soft, held with an Undo notice. One that already is, or is being changed,
 * is left alone: a second click would otherwise be a second action, and Undo would revert only
 * that one.
 */
export async function setLinkKind(
  undo: UndoController,
  replica: Replica,
  linkId: Id,
  kind: LinkKind,
): Promise<Validated<void>> {
  const busy = storing.get(replica) ?? new Set<Id>();
  storing.set(replica, busy);
  if (busy.has(linkId) || replica.state().links.get(linkId)?.kind === kind) {
    return { ok: true, value: undefined };
  }
  busy.add(linkId);
  try {
    return await undo.edit(notices.linkKindChanged(kind), (options) =>
      replica.setLinkField(linkId, 'kind', kind, options),
    );
  } finally {
    busy.delete(linkId);
  }
}
