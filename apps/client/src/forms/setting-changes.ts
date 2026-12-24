import type { AppController } from '@tdl/app-core';
import { DEFAULT_SETTINGS, presetField, type PresetId, type Validated } from '@tdl/domain';
import type { SettingsMode } from '../display/settings-display.ts';
import { errorKey } from './account-forms.ts';

// Writing settings, and turning a refusal or failure into the translation key of an error to show.
// Changes made in Settings go where its mode says (saveSettings); changes made outside Settings (the
// page switcher, the show/hide toggles, Reset) go where their effective value comes from
// (changeSettings, through AppController.changeSetting).

type SettingChange = { field: string; value: unknown };

/** Writes the changes in order with `write`, stopping at the first that fails. Returns its error key, or null. */
async function writeAll(
  changes: readonly SettingChange[],
  write: (field: string, value: unknown) => Promise<Validated<void>>,
): Promise<string | null> {
  for (const { field, value } of changes) {
    try {
      const result = await write(field, value);
      if (!result.ok) return errorKey(result.errors[0]?.code ?? 'unknown');
    } catch (error) {
      console.error(error);
      return errorKey('unknown');
    }
  }
  return null;
}

/** Changes made outside Settings: each goes where its effective value comes from. */
export async function changeSettings(
  controller: Pick<AppController, 'changeSetting'>,
  changes: readonly SettingChange[],
): Promise<string | null> {
  return writeAll(changes, (field, value) => controller.changeSetting(field, value));
}

/** Changes made in Settings: to the account's values in Account mode, to this device's in This device mode. */
export async function saveSettings(
  controller: Pick<AppController, 'setAccountSetting' | 'setDeviceOverride'>,
  mode: SettingsMode,
  changes: readonly SettingChange[],
): Promise<string | null> {
  return writeAll(changes, (field, value) =>
    mode === 'account'
      ? controller.setAccountSetting(field, value)
      : controller.setDeviceOverride(field, value),
  );
}

/** "Use account": drops this device's own value of a setting. Returns an error key, or null. */
export async function followAccount(
  controller: Pick<AppController, 'clearDeviceOverride'>,
  field: string,
): Promise<string | null> {
  try {
    await controller.clearDeviceOverride(field);
    return null;
  } catch (error) {
    console.error(error);
    return errorKey('unknown');
  }
}

/**
 * Reset on a page whose tasks are all hidden: show completed, blocked and later tasks. Not the defaults,
 * which hide completed tasks: Reset is there to show what the toggles hide.
 */
export function resetToggleChanges(preset: PresetId): { field: string; value: boolean }[] {
  return [
    { field: presetField(preset, 'showCompleted'), value: true },
    { field: presetField(preset, 'showBlocked'), value: true },
    { field: presetField(preset, 'showLater'), value: true },
  ];
}

/** "Reset navigation": the pages shown, what the app opens on and the phone's tabs, as by default. */
export function resetNavigationChanges(): SettingChange[] {
  return [
    { field: 'pagesShown', value: DEFAULT_SETTINGS.pagesShown },
    { field: 'start', value: DEFAULT_SETTINGS.start },
    { field: 'tabs', value: DEFAULT_SETTINGS.tabs },
  ];
}
