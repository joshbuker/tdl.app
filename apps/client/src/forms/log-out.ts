import type { AppController } from '@tdl/app-core';
import type { AppViewState } from '../composables/useApp.ts';
import type { UnsavedEdits } from './unsaved-edits.ts';

/** What the logout warning shows: how many changes haven't synced, and whether the session ended. */
export interface UnsyncedWarning {
  count: number;
  sessionEnded: boolean;
}

/**
 * Logs out, or, with unsynced changes and no `choice`, returns the warning to show instead
 * (changing nothing). Null means the user is logged out. What is still being typed is saved first,
 * so it counts too; if that fails, the warning counts it as a change that would be lost.
 */
export async function logOut(
  controller: Pick<AppController, 'logOut' | 'state'>,
  edits: Pick<UnsavedEdits, 'saveAll'>,
  choice?: 'discard',
): Promise<UnsyncedWarning | null> {
  const unsaved = choice === 'discard' ? 0 : await edits.saveAll();
  const state = controller.state();
  if (unsaved > 0 && state.kind === 'ready') {
    const count = state.replica.userPending().length + unsaved;
    return { count, sessionEnded: state.sessionEnded };
  }
  const result = await controller.logOut(choice);
  return result.kind === 'unsynced'
    ? { count: result.count, sessionEnded: result.sessionEnded }
    : null;
}

/**
 * Whether the log-in-again dialog shows: while the session has ended, except while the logout
 * warning is open over it (its "Log in again" closes the warning, bringing the dialog back).
 */
export function showSessionEnded(state: AppViewState, warning: UnsyncedWarning | null): boolean {
  return state.kind === 'ready' && state.sessionEnded && warning === null;
}
