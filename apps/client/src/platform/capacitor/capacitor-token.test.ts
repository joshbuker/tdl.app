import { describe, expect, test, vi } from 'vitest';
import { secureTokenStore, type SecureStoreLike } from './capacitor-token.ts';

function fakeStore(overrides: Partial<SecureStoreLike> = {}): SecureStoreLike {
  const data = new Map<string, unknown>();
  return {
    get: (key) => Promise.resolve(data.get(key) ?? null),
    set: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
    remove: (key) => Promise.resolve(data.delete(key)),
    ...overrides,
  };
}

describe('secure token store', () => {
  test('a saved token loads back', async () => {
    const tokens = secureTokenStore(fakeStore());
    await tokens.save('t');
    expect(await tokens.load()).toBe('t');
  });

  test('saving null forgets the token', async () => {
    const tokens = secureTokenStore(fakeStore());
    await tokens.save('t');
    await tokens.save(null);
    expect(await tokens.load()).toBeNull();
  });

  test('a get that throws is no token, and is logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tokens = secureTokenStore(
      fakeStore({ get: () => Promise.reject(new Error('keystore key gone')) }),
    );
    expect(await tokens.load()).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  test('a stored value that is not a string is no token', async () => {
    const tokens = secureTokenStore(fakeStore({ get: () => Promise.resolve({ not: 'a string' }) }));
    expect(await tokens.load()).toBeNull();
  });
});
