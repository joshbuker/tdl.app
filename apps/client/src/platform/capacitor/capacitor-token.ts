export interface SecureStoreLike {
  get(key: string): Promise<unknown>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<boolean>;
}

const KEY = 'session-token';

/**
 * The session token in the platform's secure storage (Android's Keystore). A token that can't be
 * read back, whether missing, not a string, or unreadable (e.g. its Keystore key is gone), is "no
 * token": the app asks to log in again.
 */
export function secureTokenStore(store: SecureStoreLike): {
  load(): Promise<string | null>;
  save(token: string | null): Promise<void>;
} {
  return {
    async load() {
      try {
        const value = await store.get(KEY);
        return typeof value === 'string' ? value : null;
      } catch (error) {
        console.error('The stored session token could not be read', error);
        return null;
      }
    },
    async save(token) {
      if (token === null) await store.remove(KEY);
      else await store.set(KEY, token);
    },
  };
}
