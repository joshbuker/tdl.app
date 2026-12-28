import type { Id, Validated } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { failureKey } from './account-forms.ts';

/**
 * Why a tag wasn't deleted, as a translation key, or null if it's gone: deleted now, or already by
 * another device, which is what the user asked for.
 */
export function tagDeletionError(
  state: Pick<DeviceState, 'tags'>,
  tagId: Id,
  result: Validated<void>,
): string | null {
  return state.tags.has(tagId) ? failureKey(result) : null;
}
