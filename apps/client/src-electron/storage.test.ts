import { nodeSqliteDriver } from '@tdl/device-store/node';
import { describe, expect, test } from 'vitest';
import { openStorage } from './storage.ts';

describe('openStorage', () => {
  test('gives the opened driver', async () => {
    const storage = openStorage(() => nodeSqliteDriver(':memory:'));
    expect(storage.error).toBeUndefined();
    expect((await storage.driver.exec('SELECT 1', [], 'values')).rows).toEqual([[1]]);
    storage.close();
  });

  test('when opening throws, every query rejects storage-unavailable', async () => {
    const failure = new Error('SQLITE_CANTOPEN: unable to open database file');
    const storage = openStorage(() => {
      throw failure;
    });
    expect(storage.error).toBe(failure);
    await expect(storage.driver.exec('SELECT 1', [], 'values')).rejects.toThrow(
      'storage-unavailable',
    );
    await expect(storage.driver.batch([])).rejects.toThrow('storage-unavailable');
    expect(() => {
      storage.close();
    }).not.toThrow();
  });
});
