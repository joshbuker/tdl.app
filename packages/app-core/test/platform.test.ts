import { DEVICE_KEY_PREFIX } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { MemoryKeyValue } from '../src/platform.ts';

describe('MemoryKeyValue', () => {
  test("clear keeps the device's own values, and delete removes one", async () => {
    const keyValue = new MemoryKeyValue();
    const own = `${DEVICE_KEY_PREFIX}note`;
    await keyValue.set(own, true);
    await keyValue.set('device-settings', {});
    await keyValue.clear();
    expect(await keyValue.get(own)).toBe(true);
    expect(await keyValue.get('device-settings')).toBeNull();
    await keyValue.delete(own);
    expect(await keyValue.get(own)).toBeNull();
  });
});
