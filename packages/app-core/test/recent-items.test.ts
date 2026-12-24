import { describe, expect, test } from 'vitest';
import { MemoryKeyValue } from '../src/platform.ts';
import { RECENT_COMMANDS_KEY, RECENT_LIMIT, RECENT_TASKS_KEY, RecentItems } from '../src/recent-items.ts';

const loaded = async (keyValue = new MemoryKeyValue()): Promise<{ recent: RecentItems; keyValue: MemoryKeyValue }> => {
  const recent = new RecentItems();
  await recent.load(keyValue);
  return { recent, keyValue };
};

describe('RecentItems', () => {
  test('the keys, and how many of each are kept', () => {
    expect([RECENT_TASKS_KEY, RECENT_COMMANDS_KEY, RECENT_LIMIT]).toEqual(['recent.tasks', 'recent.commands', 10]);
  });

  test('most recent first, each once', async () => {
    const { recent } = await loaded();
    await recent.noteTask('a');
    await recent.noteTask('b');
    await recent.noteTask('a');
    expect(recent.tasks()).toEqual(['a', 'b']);
    await recent.noteCommand('go:inbox');
    expect(recent.commands()).toEqual(['go:inbox']);
  });

  test('at most ten of each', async () => {
    const { recent } = await loaded();
    for (let i = 0; i < 12; i += 1) await recent.noteTask(`t${String(i)}`);
    expect(recent.tasks()).toEqual(['t11', 't10', 't9', 't8', 't7', 't6', 't5', 't4', 't3', 't2']);
  });

  test('stored on the device, and a new one on the same store loads them', async () => {
    const { recent, keyValue } = await loaded();
    await recent.noteTask('a');
    await recent.noteCommand('create:task');
    expect(await keyValue.get(RECENT_TASKS_KEY)).toEqual(['a']);
    expect(await keyValue.get(RECENT_COMMANDS_KEY)).toEqual(['create:task']);
    const reopened = await loaded(keyValue);
    expect(reopened.recent.tasks()).toEqual(['a']);
    expect(reopened.recent.commands()).toEqual(['create:task']);
  });

  test('a stored value that is not a list of strings is ignored', async () => {
    const keyValue = new MemoryKeyValue();
    await keyValue.set(RECENT_TASKS_KEY, { nope: true });
    await keyValue.set(RECENT_COMMANDS_KEY, ['ok', 3]);
    const { recent } = await loaded(keyValue);
    expect(recent.tasks()).toEqual([]);
    expect(recent.commands()).toEqual([]);
  });

  test('two noted at once are both kept, in memory and stored', async () => {
    const { recent, keyValue } = await loaded();
    await Promise.all([recent.noteTask('a'), recent.noteTask('b')]);
    expect(recent.tasks()).toEqual(['b', 'a']);
    expect(await keyValue.get(RECENT_TASKS_KEY)).toEqual(['b', 'a']);
  });

  test('one noted just before a reset does not land in the next session', async () => {
    const { recent } = await loaded();
    const first = recent.noteTask('a');
    const old = recent.noteTask('b');
    recent.reset();
    const next = new MemoryKeyValue();
    await recent.load(next);
    await Promise.all([first, old]);
    expect(recent.tasks()).toEqual([]);
    expect(await next.get(RECENT_TASKS_KEY)).toBeNull();
  });

  test('reset forgets them in memory, and noting does nothing until loaded again', async () => {
    const { recent, keyValue } = await loaded();
    await recent.noteTask('a');
    recent.reset();
    expect(recent.tasks()).toEqual([]);
    await recent.noteTask('b');
    expect(recent.tasks()).toEqual([]);
    expect(await keyValue.get(RECENT_TASKS_KEY)).toEqual(['a']);
  });
});
