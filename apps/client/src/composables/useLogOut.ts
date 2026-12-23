import { inject, type InjectionKey } from 'vue';

/**
 * Starts logging out (MainLayout's flow: with unsynced changes, its warning shows first), so Log out
 * in the header's ⋯ menu and in Settings → Account work the same way.
 */
export const logOutKey: InjectionKey<() => Promise<void>> = Symbol('log-out');

export function useLogOut(): () => Promise<void> {
  const logOut = inject(logOutKey);
  if (logOut === undefined) throw new Error('log-out-not-provided');
  return logOut;
}
