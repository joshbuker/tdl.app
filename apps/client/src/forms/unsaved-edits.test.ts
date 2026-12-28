import { describe, expect, test } from 'vitest';
import { UnsavedEdits } from './unsaved-edits.ts';

describe('UnsavedEdits', () => {
  test('saves every editor registered, and none that has gone', async () => {
    const edits = new UnsavedEdits();
    const saved: string[] = [];
    const save = (name: string) => () => {
      saved.push(name);
      return Promise.resolve();
    };
    edits.add(save('title'));
    const remove = edits.add(save('gone'));
    edits.add(save('notes'));
    remove();
    expect(await edits.saveAll()).toBe(0);
    expect(saved).toEqual(['title', 'notes']);
  });

  test('one that fails, even at once, is counted and leaves the others saved', async () => {
    const edits = new UnsavedEdits();
    let saved = 0;
    edits.add(() => Promise.reject(new Error('store-full')));
    edits.add(() => {
      throw new Error('broken');
    });
    edits.add(() => {
      saved += 1;
      return Promise.resolve();
    });
    expect(await edits.saveAll()).toBe(2);
    expect(saved).toBe(1);
  });
});
