import { describe, expect, test } from 'vitest';
import { MemoryKeyValue } from '../src/platform.ts';
import { SettingsStore } from '../src/settings-store.ts';

const loaded = async (keyValue = new MemoryKeyValue()): Promise<{ store: SettingsStore; keyValue: MemoryKeyValue }> => {
  const store = new SettingsStore();
  await store.load(keyValue);
  return { store, keyValue };
};

describe('SettingsStore', () => {
  test('an override wins over the account value, and clearing it falls back', async () => {
    const { store } = await loaded();
    const account = new Map([['theme', 'light']]);
    expect(store.effective(account).theme).toBe('light');

    expect(await store.set('theme', 'dark')).toEqual({ ok: true, value: undefined });
    expect(store.effective(account).theme).toBe('dark');

    await store.clear('theme');
    expect(store.effective(account).theme).toBe('light');
    expect(store.get('theme')).toBeUndefined();
  });

  test('an invalid override is refused with field errors and changes nothing', async () => {
    const { store, keyValue } = await loaded();
    expect(await store.set('theme', 'neon')).toEqual({ ok: false, errors: [{ field: 'theme', code: 'invalid' }] });
    expect(await store.set('nonsense', 1)).toMatchObject({ ok: false });
    expect(store.get('theme')).toBeUndefined();
    expect(await keyValue.get('device-settings')).toBeNull();
  });

  test("a device's own description can't be overridden", async () => {
    const { store, keyValue } = await loaded();
    const field = 'device.0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
    expect(await store.set(field, { kind: 'android' })).toEqual({ ok: false, errors: [{ field, code: 'forbidden' }] });
    expect(await keyValue.get('device-settings')).toBeNull();
  });

  test("a saved preset can't be overridden, but how its page is now can", async () => {
    const { store } = await loaded();
    const id = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
    const field = `saved.${id}.title`;
    expect(await store.set(field, 'Mine')).toEqual({ ok: false, errors: [{ field, code: 'forbidden' }] });
    expect(await store.set(`preset.saved-${id}.page`, 'tree')).toEqual({ ok: true, value: undefined });
  });

  test('overrides are stored, and a new store on the same key-value store loads them', async () => {
    const { store, keyValue } = await loaded();
    await store.set('theme', 'dark');
    expect(await keyValue.get('device-settings')).toEqual({ theme: 'dark' });

    const reopened = await loaded(keyValue);
    expect(reopened.store.get('theme')).toBe('dark');
  });

  test('reset forgets the overrides in memory', async () => {
    const { store } = await loaded();
    await store.set('theme', 'dark');
    store.reset();
    expect(store.get('theme')).toBeUndefined();
    await expect(store.set('theme', 'dark')).rejects.toThrow('not-loaded');
  });

  test('the effective settings are the same object until an input changes', async () => {
    const { store } = await loaded();
    const account = new Map<string, unknown>();
    const first = store.effective(account);
    expect(store.effective(account)).toBe(first);
    await store.set('theme', 'dark');
    expect(store.effective(account)).not.toBe(first);
  });

  test('stored junk loads as no overrides', async () => {
    const keyValue = new MemoryKeyValue();
    await keyValue.set('device-settings', ['theme']);
    expect((await loaded(keyValue)).store.get('theme')).toBeUndefined();
  });

  test('overlapping changes to different fields all count, in memory and stored', async () => {
    const { store, keyValue } = await loaded();
    await Promise.all([store.set('theme', 'dark'), store.set('sounds', false)]);
    expect(store.get('theme')).toBe('dark');
    expect(store.get('sounds')).toBe(false);
    expect(await keyValue.get('device-settings')).toEqual({ theme: 'dark', sounds: false });
  });

  test('a reset while a load or a write is pending is not undone by it', async () => {
    const keyValue = new MemoryKeyValue();
    await keyValue.set('device-settings', { theme: 'dark' });
    const store = new SettingsStore();
    const loading = store.load(keyValue);
    store.reset();
    await loading;
    expect(store.get('theme')).toBeUndefined();

    await store.load(keyValue);
    const setting = store.set('theme', 'light');
    store.reset();
    await setting;
    expect(store.get('theme')).toBeUndefined();
    expect(await keyValue.get('device-settings')).toEqual({ theme: 'dark' });
  });
});
