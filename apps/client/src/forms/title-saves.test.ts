import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SAVE_WAIT_LIMIT_MS, TitleSaves } from './title-saves.ts';

/** A save that ends when told to. */
function slowSave(): { save: Promise<void>; end: () => void; fail: () => void } {
  let end = (): void => undefined;
  let fail = (): void => undefined;
  const save = new Promise<void>((resolve, reject) => {
    end = resolve;
    fail = () => {
      reject(new Error('storage-full'));
    };
  });
  return { save, end, fail };
}

describe('TitleSaves', () => {
  let saves: TitleSaves;
  let done: string[];
  const act = (name: string) => () => {
    done.push(name);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    saves = new TitleSaves();
    done = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('with nothing being saved, an action runs at once', () => {
    void saves.whenSaved('complete', act('complete'));
    expect(done).toEqual(['complete']);
  });

  test('an action waits for every save that is running, then runs once', async () => {
    const [first, second] = [slowSave(), slowSave()];
    void saves.track(first.save);
    void saves.track(second.save);
    const acting = saves.whenSaved('complete', act('complete'));
    first.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toEqual([]);
    second.end();
    await acting;
    expect(done).toEqual(['complete']);
    await vi.advanceTimersByTimeAsync(SAVE_WAIT_LIMIT_MS);
    expect(done).toEqual(['complete']);

    // Both have ended, so the next doesn't wait.
    void saves.whenSaved('tags', act('tags'));
    expect(done).toEqual(['complete', 'tags']);
  });

  test('a save that fails says so to its own caller, and the action still runs', async () => {
    const { save, fail } = slowSave();
    const saving = saves.track(save);
    const acting = saves.whenSaved('complete', act('complete'));
    fail();
    await expect(saving).rejects.toThrow('storage-full');
    await acting;
    expect(done).toEqual(['complete']);
  });

  test('a save that never ends holds an action only so long, and the next not at all', async () => {
    void saves.track(slowSave().save);
    void saves.whenSaved('complete', act('complete'));
    await vi.advanceTimersByTimeAsync(SAVE_WAIT_LIMIT_MS - 1);
    expect(done).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toEqual(['complete']);
    void saves.whenSaved('tags', act('tags'));
    expect(done).toEqual(['complete', 'tags']);
  });

  test('a second press on what is waiting does nothing more; other actions run in order', async () => {
    const { save, end } = slowSave();
    void saves.track(save);
    void saves.whenSaved('complete', act('complete'));
    void saves.whenSaved('complete', act('complete again'));
    void saves.whenSaved('tags', act('tags'));
    end();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toEqual(['complete', 'tags']);
    void saves.whenSaved('complete', act('complete later'));
    expect(done).toEqual(['complete', 'tags', 'complete later']);
  });
});
