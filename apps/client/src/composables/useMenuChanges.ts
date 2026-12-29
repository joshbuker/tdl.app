import { ref, type Ref } from 'vue';
import type { SettingUpdate } from '../forms/setting-changes.ts';

/**
 * Storing what is tapped in a menu that stays open. Why a change couldn't be saved shows in the
 * menu it was made in, or, if that has closed since, goes to `onError`.
 */
export function useMenuChanges(
  shown: Readonly<Ref<boolean>>,
  /** Stores a change, in turn. Gives why it couldn't (a translation key), or null. */
  store: (update: SettingUpdate) => Promise<string | null>,
  onError: (key: string) => void,
) {
  /** Counts the times it was opened, to tell whether it's still the menu a tap was made in. */
  let openings = 0;
  /** Why the last change couldn't be saved (a translation key). */
  const error = ref<string | null>(null);

  /** The menu is opening. */
  function opened(): void {
    openings += 1;
    error.value = null;
  }

  /** Stores a change, saying why if it can't be. Whether it was stored. */
  async function change(update: SettingUpdate): Promise<boolean> {
    const tapped = openings;
    error.value = null;
    const refused = await store(update);
    if (refused === null) return true;
    if (shown.value && tapped === openings) error.value = refused;
    else onError(refused);
    return false;
  }

  return { error, change, opened, opening: () => openings };
}
