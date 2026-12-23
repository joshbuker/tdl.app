import type { Settings } from '@tdl/domain';
import checkedUrl from '../assets/sounds/task-checked.wav';
import uncheckedUrl from '../assets/sounds/task-unchecked.wav';

// The sounds of checking and unchecking a task, from #3.

const SOUND_URLS = { checked: checkedUrl, unchecked: uncheckedUrl };

/** The sound for checking (`completed`) or unchecking a task, or null when sounds are off. */
export function completionSound(
  completed: boolean,
  settings: Pick<Settings, 'sounds'>,
): 'checked' | 'unchecked' | null {
  if (!settings.sounds) return null;
  return completed ? 'checked' : 'unchecked';
}

/**
 * Plays the sound for checking or unchecking a task, if sounds are on. A sound the device won't
 * play (e.g. before the user has interacted with the page) is skipped without an error.
 */
export function playCompletionSound(completed: boolean, settings: Pick<Settings, 'sounds'>): void {
  const sound = completionSound(completed, settings);
  if (sound === null) return;
  new Audio(SOUND_URLS[sound]).play().catch(() => undefined);
}
