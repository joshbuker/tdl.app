import { DEFAULT_SETTINGS, type Settings } from '@tdl/domain';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { completionSound, playCompletionSound } from './sounds.ts';

const s: Settings = { ...DEFAULT_SETTINGS };

describe('completionSound', () => {
  test('checking a task plays the checked sound, unchecking the unchecked one', () => {
    expect(completionSound(true, s)).toBe('checked');
    expect(completionSound(false, s)).toBe('unchecked');
  });

  test('nothing when sounds are off', () => {
    expect(completionSound(true, { ...s, sounds: false })).toBeNull();
    expect(completionSound(false, { ...s, sounds: false })).toBeNull();
  });
});

describe('playCompletionSound', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubAudio(play: () => Promise<void>): string[] {
    const sources: string[] = [];
    vi.stubGlobal(
      'Audio',
      class {
        constructor(src: string) {
          sources.push(src);
        }
        play = play;
      },
    );
    return sources;
  }

  test('plays the sound for the change', () => {
    const play = vi.fn(() => Promise.resolve());
    const sources = stubAudio(play);
    playCompletionSound(true, s);
    playCompletionSound(false, s);
    expect(play).toHaveBeenCalledTimes(2);
    expect(sources[0]).toMatch(/task-checked\.wav$/);
    expect(sources[1]).toMatch(/task-unchecked\.wav$/);
  });

  test('plays nothing when sounds are off', () => {
    const play = vi.fn(() => Promise.resolve());
    stubAudio(play);
    playCompletionSound(true, { ...s, sounds: false });
    expect(play).not.toHaveBeenCalled();
  });

  test("a sound the device refuses to play (e.g. before any tap) isn't an error", async () => {
    stubAudio(() => Promise.reject(new DOMException('not allowed', 'NotAllowedError')));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      playCompletionSound(true, s);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
