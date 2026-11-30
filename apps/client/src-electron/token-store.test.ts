import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { fileTokenStore, type SafeStorageLike } from './token-store.ts';

/** Encrypts by reversing and prefixing `enc:`; it also decrypts an older `old:` form, asking for it to be re-encrypted. */
function fakeSafeStorage(
  options: {
    available?: boolean;
    backend?: string;
    encryptDelayMs?: number;
    encryptFails?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const safeStorage: SafeStorageLike = {
    isAsyncEncryptionAvailable: () => Promise.resolve(options.available ?? true),
    getSelectedStorageBackend: () => options.backend ?? 'gnome_libsecret',
    encryptStringAsync: (text) => {
      calls.push('encrypt');
      if (options.encryptFails === true) return Promise.reject(new Error('keyring locked'));
      if (options.encryptDelayMs !== undefined) {
        const delayed = Buffer.from(`enc:${[...text].reverse().join('')}`);
        return new Promise((resolve) => setTimeout(() => resolve(delayed), options.encryptDelayMs));
      }
      return Promise.resolve(Buffer.from(`enc:${[...text].reverse().join('')}`));
    },
    decryptStringAsync: (data) => {
      calls.push('decrypt');
      const text = data.toString();
      if (!text.startsWith('enc:') && !text.startsWith('old:'))
        return Promise.reject(new Error('Error while decrypting the ciphertext'));
      return Promise.resolve({
        result: [...text.slice(4)].reverse().join(''),
        shouldReEncrypt: text.startsWith('old:'),
      });
    },
  };
  return { safeStorage, calls };
}

describe('fileTokenStore', () => {
  const dirs: string[] = [];
  const tempFile = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'tdl-token-'));
    dirs.push(dir);
    return join(dir, 'session-token');
  };

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  test('on Linux with a keyring it saves, and a new store on the same file loads the token', async () => {
    const file = tempFile();
    const { safeStorage } = fakeSafeStorage({ backend: 'gnome_libsecret' });
    await fileTokenStore({ file, safeStorage, platform: 'linux' }).save('secret-token');
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).not.toContain('secret-token');
    expect(await fileTokenStore({ file, safeStorage, platform: 'linux' }).load()).toBe(
      'secret-token',
    );
  });

  test.each(['basic_text', 'unknown'])(
    'on Linux with %s the token stays in memory only',
    async (backend) => {
      const file = tempFile();
      const { safeStorage } = fakeSafeStorage({ backend });
      const store = fileTokenStore({ file, safeStorage, platform: 'linux' });
      await store.save('secret-token');
      expect(existsSync(file)).toBe(false);
      expect(await store.load()).toBe('secret-token');
      expect(await fileTokenStore({ file, safeStorage, platform: 'linux' }).load()).toBeNull();
    },
  );

  test('without a storage backend on Linux, a file saved earlier is deleted on the next save', async () => {
    const file = tempFile();
    writeFileSync(file, 'enc:old');
    const { safeStorage } = fakeSafeStorage({ backend: 'basic_text' });
    await fileTokenStore({ file, safeStorage, platform: 'linux' }).save('secret-token');
    expect(existsSync(file)).toBe(false);
  });

  test('where encryption is unavailable, the token stays in memory only', async () => {
    const file = tempFile();
    const { safeStorage } = fakeSafeStorage({ available: false });
    const store = fileTokenStore({ file, safeStorage, platform: 'win32' });
    await store.save('secret-token');
    expect(existsSync(file)).toBe(false);
    expect(await store.load()).toBe('secret-token');
  });

  test('where encrypting fails, the token stays in memory only and an earlier file is deleted', async () => {
    const file = tempFile();
    writeFileSync(file, 'enc:dlo');
    const { safeStorage } = fakeSafeStorage({ encryptFails: true });
    const store = fileTokenStore({ file, safeStorage, platform: 'linux' });
    await store.save('secret-token');
    expect(existsSync(file)).toBe(false);
    expect(await store.load()).toBe('secret-token');
    expect(await fileTokenStore({ file, safeStorage, platform: 'linux' }).load()).toBeNull();
    await store.save(null);
    expect(await store.load()).toBeNull();
  });

  test('on macOS and Windows the backend does not matter', async () => {
    const file = tempFile();
    const { safeStorage } = fakeSafeStorage({ backend: 'unknown' });
    await fileTokenStore({ file, safeStorage, platform: 'darwin' }).save('secret-token');
    expect(await fileTokenStore({ file, safeStorage, platform: 'darwin' }).load()).toBe(
      'secret-token',
    );
  });

  test('save(null) deletes the file', async () => {
    const file = tempFile();
    const { safeStorage } = fakeSafeStorage();
    const store = fileTokenStore({ file, safeStorage, platform: 'linux' });
    await store.save('secret-token');
    await store.save(null);
    expect(existsSync(file)).toBe(false);
    expect(await store.load()).toBeNull();
  });

  test('a missing file loads as null', async () => {
    const { safeStorage } = fakeSafeStorage();
    expect(
      await fileTokenStore({ file: tempFile(), safeStorage, platform: 'linux' }).load(),
    ).toBeNull();
  });

  test('a file that fails to decrypt loads as null', async () => {
    const file = tempFile();
    writeFileSync(file, 'garbage');
    const { safeStorage } = fakeSafeStorage();
    expect(await fileTokenStore({ file, safeStorage, platform: 'linux' }).load()).toBeNull();
  });

  test('shouldReEncrypt rewrites the file', async () => {
    const file = tempFile();
    writeFileSync(file, 'old:nekot-terces');
    const { safeStorage, calls } = fakeSafeStorage();
    expect(await fileTokenStore({ file, safeStorage, platform: 'linux' }).load()).toBe(
      'secret-token',
    );
    expect(calls).toEqual(['decrypt', 'encrypt']);
    expect(readFileSync(file, 'utf8')).toBe('enc:nekot-terces');
  });

  test('a logout while a save is still encrypting leaves no token behind', async () => {
    const file = tempFile();
    const { safeStorage } = fakeSafeStorage({ encryptDelayMs: 30 });
    const store = fileTokenStore({ file, safeStorage, platform: 'linux' });
    const first = store.save('secret-token');
    const logout = store.save(null);
    await Promise.all([first, logout]);
    expect(existsSync(file)).toBe(false);
    expect(await store.load()).toBeNull();
    expect(await fileTokenStore({ file, safeStorage, platform: 'linux' }).load()).toBeNull();
  });
});
