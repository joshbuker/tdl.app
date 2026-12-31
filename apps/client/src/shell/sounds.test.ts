import { DEFAULT_SETTINGS, type Settings } from '@tdl/domain';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { completionSound, CompletionSounds } from './sounds.ts';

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

describe('CompletionSounds', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A device that notes the files it fetches and plays; each file holds its own address. */
  function stubDevice({ resume = () => Promise.resolve() } = {}) {
    const device = { fetched: [] as string[], played: [] as string[], suspended: 0, online: true };
    vi.stubGlobal('fetch', (url: string) => {
      device.fetched.push(url);
      return device.online
        ? Promise.resolve(new Response(new TextEncoder().encode(url)))
        : Promise.reject(new TypeError('Failed to fetch'));
    });
    vi.stubGlobal(
      'AudioContext',
      class {
        destination = {};
        resume = resume;
        suspend = () => {
          device.suspended += 1;
          return Promise.resolve();
        };
        decodeAudioData = (file: ArrayBuffer) => Promise.resolve(new TextDecoder().decode(file));
        createBufferSource = () => ({
          buffer: '',
          onended: () => undefined,
          connect: () => undefined,
          start() {
            device.played.push(this.buffer);
            this.onended();
          },
        });
      },
    );
    return device;
  }
  const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

  test('plays the sound for the change, and then lets go of the audio', async () => {
    const device = stubDevice();
    const sounds = new CompletionSounds();
    sounds.play(true, s);
    await settled();
    sounds.play(false, s);
    await settled();
    expect(device.played).toEqual([
      expect.stringMatching(/task-checked\.wav$/),
      expect.stringMatching(/task-unchecked\.wav$/),
    ]);
    expect(device.suspended).toBe(2);
  });

  test('once loaded, plays offline, as often as asked', async () => {
    const device = stubDevice();
    const sounds = new CompletionSounds();
    sounds.load();
    await settled();
    device.online = false;
    sounds.play(true, s);
    sounds.play(true, s);
    sounds.play(false, s);
    await settled();
    expect(device.played).toHaveLength(3);
    expect(device.fetched).toHaveLength(2);
  });

  test("a sound that couldn't be loaded is tried again when it's played", async () => {
    const device = stubDevice();
    device.online = false;
    const sounds = new CompletionSounds();
    sounds.load();
    await settled();
    device.online = true;
    sounds.play(true, s);
    await settled();
    expect(device.played).toHaveLength(1);
  });

  test('plays nothing when sounds are off', async () => {
    const device = stubDevice();
    new CompletionSounds().play(true, { ...s, sounds: false });
    await settled();
    expect(device.played).toEqual([]);
  });

  test("a sound that can't load or play isn't an error", async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      stubDevice({ resume: () => Promise.reject(new DOMException('no', 'NotAllowedError')) });
      new CompletionSounds().play(true, s);
      await settled();
      const device = stubDevice();
      device.online = false;
      const sounds = new CompletionSounds();
      sounds.load();
      sounds.play(true, s);
      await settled();
      expect(device.played).toEqual([]);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
