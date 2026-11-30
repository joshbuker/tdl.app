// Where the desktop app keeps the session token: encrypted by the operating system's protected
// storage, or, where there is none, in memory only. No Electron import, so Vitest tests it with a
// fake safeStorage.
import { randomBytes } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';

/** The asynchronous part of Electron's `safeStorage` (the synchronous methods are deprecated in 45). */
export interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  /** Linux only. */
  getSelectedStorageBackend?(): string;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(data: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export interface TokenStore {
  load(): Promise<string | null>;
  save(token: string | null): Promise<void>;
}

/** Linux backends that don't protect anything: Chromium falls back to a hard-coded key. */
const UNPROTECTED_LINUX_BACKENDS = new Set(['basic_text', 'unknown']);

/**
 * A token store that writes the encrypted token to `file` when the operating system protects it
 * (encryption is available and, on Linux, the backend isn't `basic_text` or `unknown`); otherwise it
 * keeps the token in memory only and deletes `file`, as it does when encrypting or writing fails. A missing or unreadable file, or one that
 * won't decrypt, loads as null; a file `safeStorage` asks to re-encrypt is rewritten.
 */
export function fileTokenStore(options: {
  file: string;
  safeStorage: SafeStorageLike;
  platform: NodeJS.Platform;
}): TokenStore {
  const { file, safeStorage, platform } = options;
  let memory: string | null = null;
  // Set when the protected storage refused the last token: it's kept in memory only, as without one.
  let memoryOnly = false;
  // Saves run one at a time, in order, and loads wait for them: a logout (`save(null)`) can't be
  // overtaken by an earlier save that is still encrypting.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task, task);
    queue = result.catch(() => undefined);
    return result;
  };

  const isProtected = async (): Promise<boolean> => {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
    if (platform !== 'linux') return true;
    return !UNPROTECTED_LINUX_BACKENDS.has(safeStorage.getSelectedStorageBackend?.() ?? 'unknown');
  };

  const write = async (token: string): Promise<void> => {
    const data = await safeStorage.encryptStringAsync(token);
    const temporary = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temporary, data, { mode: 0o600 });
    try {
      await rename(temporary, file);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  };

  const remove = async (): Promise<void> => {
    await rm(file, { force: true });
  };

  return {
    load: () =>
      enqueue(async () => {
        if (memoryOnly || !(await isProtected())) return memory;
        let data: Buffer;
        try {
          data = await readFile(file);
        } catch {
          return null; // missing or unreadable: no token, so the app asks to log in again
        }
        let decrypted: { result: string; shouldReEncrypt: boolean };
        try {
          decrypted = await safeStorage.decryptStringAsync(data);
        } catch {
          return null;
        }
        if (decrypted.shouldReEncrypt) {
          try {
            await write(decrypted.result);
          } catch {
            // The token still works; re-encrypting can wait for the next start.
          }
        }
        return decrypted.result;
      }),

    save: (token) =>
      enqueue(async () => {
        memory = token;
        memoryOnly = false;
        if (token === null || !(await isProtected())) {
          await remove();
          return;
        }
        try {
          await write(token);
        } catch {
          // The keyring is there but refused (e.g. locked): keep the token in memory only, so the
          // login still works, and don't leave an older token behind.
          memoryOnly = true;
          await remove().catch(() => undefined);
        }
      }),
  };
}
