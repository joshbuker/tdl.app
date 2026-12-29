import { describe, expect, test, vi } from 'vitest';
import { openPool, type InstallPool } from './open-pool.ts';

const inUse = () =>
  new DOMException('Access Handles cannot be created', 'NoModificationAllowedError');

/** A clock that moves only when something waits. */
function clock() {
  let now = 0;
  return {
    now: () => now,
    wait: (ms: number) => {
      now += ms;
      return Promise.resolve();
    },
  };
}

describe('openPool', () => {
  test('waits for files another page still has open', async () => {
    const install = vi
      .fn<InstallPool<string>>()
      .mockRejectedValueOnce(inUse())
      .mockRejectedValueOnce(inUse())
      .mockResolvedValue('pool');
    await expect(openPool(install, 'tdl-app', clock())).resolves.toBe('pool');
    expect(install).toHaveBeenCalledTimes(3);
  });

  test('a failed try never deletes what is stored, and can be repeated', async () => {
    const install = vi.fn<InstallPool<string>>().mockResolvedValue('pool');
    await openPool(install, 'tdl-app', clock());
    expect(install).toHaveBeenCalledWith({
      name: 'tdl-app',
      preserveOnInitFailure: true,
      forceReinitIfPreviouslyFailed: true,
    });
  });

  test('gives up after 5 seconds, with the reason', async () => {
    const install = vi.fn<InstallPool<string>>().mockImplementation(() => Promise.reject(inUse()));
    const time = clock();
    await expect(openPool(install, 'tdl-app', time)).rejects.toThrow(
      'Access Handles cannot be created',
    );
    expect(time.now()).toBe(5000);
  });

  test('any other failure is reported at once', async () => {
    const blocked = new DOMException('Storage is blocked.', 'SecurityError');
    const install = vi.fn<InstallPool<string>>().mockRejectedValue(blocked);
    await expect(openPool(install, 'tdl-app', clock())).rejects.toBe(blocked);
    expect(install).toHaveBeenCalledTimes(1);
  });
});
