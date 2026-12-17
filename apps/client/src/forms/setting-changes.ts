import type { AppController } from '@tdl/app-core';
import { DEFAULT_PRESET_VIEW, presetField, type PresetId } from '@tdl/domain';
import { errorKey } from './account-forms.ts';

// Settings changed outside Settings (the page switcher, the show/hide toggles, Reset): each goes
// where its effective value comes from (AppController.changeSetting), and a refusal or failure
// becomes the translation key of an error to show.

type Changer = Pick<AppController, 'changeSetting'>;

/** Writes the changes in order, stopping at the first that fails. Returns its error key, or null. */
export async function changeSettings(
  controller: Changer,
  changes: readonly { field: string; value: unknown }[],
): Promise<string | null> {
  for (const { field, value } of changes) {
    try {
      const result = await controller.changeSetting(field, value);
      if (!result.ok) return errorKey(result.errors[0]?.code ?? 'unknown');
    } catch (error) {
      console.error(error);
      return errorKey('unknown');
    }
  }
  return null;
}

/** Reset on a page whose tasks are all hidden: show completed and blocked tasks, as by default. */
export function resetToggleChanges(preset: PresetId): { field: string; value: boolean }[] {
  return [
    { field: presetField(preset, 'showCompleted'), value: DEFAULT_PRESET_VIEW.showCompleted },
    { field: presetField(preset, 'showBlocked'), value: DEFAULT_PRESET_VIEW.showBlocked },
  ];
}
