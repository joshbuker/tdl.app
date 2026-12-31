import type { Settings } from '@tdl/domain';
import checkedUrl from '../assets/sounds/task-checked.wav';
import uncheckedUrl from '../assets/sounds/task-unchecked.wav';

// The sounds of checking and unchecking a task, from #3. They are kept in memory from the app's
// start, so that they play offline too. That takes Web Audio: the content security policy doesn't
// let an <audio> element play from memory, and phones may put off loading one until it plays.

const SOUND_URLS = { checked: checkedUrl, unchecked: uncheckedUrl };
type Sound = keyof typeof SOUND_URLS;

/** The sound for checking (`completed`) or unchecking a task, or null when sounds are off. */
export function completionSound(
  completed: boolean,
  settings: Pick<Settings, 'sounds'>,
): Sound | null {
  if (!settings.sounds) return null;
  return completed ? 'checked' : 'unchecked';
}

export class CompletionSounds {
  readonly #files = new Map<Sound, Promise<ArrayBuffer>>();
  #context: AudioContext | null = null;
  #playing = 0;

  /** Loads the sounds that aren't yet. One that fails to load is tried again when it's played. */
  load(): void {
    for (const sound of ['checked', 'unchecked'] as const) {
      this.#file(sound).catch(() => undefined);
    }
  }

  /**
   * Plays the sound for checking or unchecking a task, if sounds are on. A sound the device won't
   * play (e.g. before the user has interacted with the page) is skipped without an error.
   */
  play(completed: boolean, settings: Pick<Settings, 'sounds'>): void {
    const sound = completionSound(completed, settings);
    if (sound !== null) this.#start(sound).catch(() => undefined);
  }

  #file(sound: Sound): Promise<ArrayBuffer> {
    const known = this.#files.get(sound);
    if (known !== undefined) return known;
    const file = fetch(SOUND_URLS[sound]).then((response) => {
      if (!response.ok) throw new Error(`${sound}: ${String(response.status)}`);
      return response.arrayBuffer();
    });
    this.#files.set(sound, file);
    file.catch(() => this.#files.delete(sound));
    return file;
  }

  async #start(sound: Sound): Promise<void> {
    const context = (this.#context ??= new AudioContext());
    this.#playing += 1;
    try {
      const [file] = await Promise.all([this.#file(sound), context.resume()]);
      const source = context.createBufferSource();
      // Decoding empties what it's given, so it gets a copy.
      source.buffer = await context.decodeAudioData(file.slice(0));
      source.connect(context.destination);
      await new Promise<void>((resolve) => {
        source.onended = () => {
          resolve();
        };
        source.start();
      });
    } finally {
      this.#playing -= 1;
      // Lets go of the device's audio until the next sound.
      if (this.#playing === 0) await context.suspend();
    }
  }
}

export const sounds = new CompletionSounds();
