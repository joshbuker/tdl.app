import {
  savedField,
  savedIdOfPreset,
  savedPresetId,
  type Id,
  type PresetId,
  type Validated,
} from '@tdl/domain';
import type { EditOptions } from '@tdl/sync';
import { watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { failureKey } from '../forms/account-forms.ts';
import { saveChanges } from '../forms/saved-presets.ts';
import { presetOfRoute, rememberedPath } from '../shell/navigation.ts';
import { notices } from '../shell/notices.ts';
import { useApp, useSettings } from './useApp.ts';

const FAILED = 'errors.unknown';

/**
 * Makes a saved preset with `make`, held with an Undo notice, then opens it, unless the user has
 * gone elsewhere meanwhile. Undo goes back to the page it was made on. Returns why it couldn't be
 * made (a translation key), or null.
 */
export function useMakeSaved() {
  const { state, controller } = useApp();
  const settings = useSettings();
  const route = useRoute();
  const router = useRouter();

  /** The last one made, and the page it was made on. */
  let made: { id: Id; from: string } | null = null;
  watch(
    () => settings.value.saved,
    async (saved) => {
      if (made === null || saved.has(made.id)) return;
      const { id, from } = made;
      made = null;
      // Deleted, here or on another device, rather than undone: its page says so.
      if (controller.accountSetting(savedField(id, 'deleted')) === true) return;
      if (presetOfRoute(route.params) === savedPresetId(id)) await router.replace(from);
    },
  );

  return async (
    title: string,
    make: (options: EditOptions) => Promise<Validated<Id>>,
  ): Promise<string | null> => {
    const current = state.value;
    if (current.kind !== 'ready') return FAILED;
    const from = route.path;
    let result: Validated<Id>;
    try {
      result = await current.undo.edit(notices.savedCreated(title.trim()), make);
    } catch (error) {
      console.error(error);
      return FAILED;
    }
    if (!result.ok) return failureKey(result);
    made = { id: result.value, from };
    if (route.path === from) {
      await router.push(rememberedPath(savedPresetId(result.value), controller.settings()));
    }
    return null;
  };
}

/** Makes a saved preset's changes what is saved, held with an Undo notice. Returns why it couldn't (a translation key), or null. */
export function useSaveChanges(): (preset: PresetId) => Promise<string | null> {
  const { state, controller } = useApp();
  return async (preset) => {
    const current = state.value;
    const id = savedIdOfPreset(preset);
    const title = controller.settings().saved.get(id ?? '')?.title;
    if (current.kind !== 'ready' || id === null || title === undefined) return FAILED;
    try {
      const result = await current.undo.edit(notices.savedChanged(title), (options) =>
        saveChanges(controller, id, options),
      );
      return failureKey(result);
    } catch (error) {
      console.error(error);
      return FAILED;
    }
  };
}
