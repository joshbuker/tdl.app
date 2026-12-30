// Saved presets (Filtering and sorting): filters and sorts kept under a name. Each is a few of the
// account's settings, which settings.ts reads, as it needs them for a preset's default view.
import type { Id } from './model.ts';
import { SAVED_PREFIX } from './preset-prefixes.ts';
import { savedIdOfPreset, type BasePreset, type PresetId, type SavedPreset } from './settings.ts';

/** The preset that shows a saved one. */
export function savedPresetId(id: Id): PresetId {
  return `${SAVED_PREFIX}${id}`;
}

/** The preset whose tasks it shows: itself, or a saved one's base. Null for a saved one that isn't there. */
export function baseOf({ saved }: { saved: ReadonlyMap<Id, Pick<SavedPreset, 'base'>> }, preset: PresetId): BasePreset | null {
  const id = savedIdOfPreset(preset);
  return id === null ? (preset as BasePreset) : (saved.get(id)?.base ?? null);
}
