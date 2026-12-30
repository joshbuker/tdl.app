import type { AppController } from '@tdl/app-core';
import {
  baseOf,
  defaultPresetView,
  defaultViewOf,
  newId,
  presetView,
  sameViewValue,
  savedField,
  savedPresetId,
  validateListInput,
  type BasePreset,
  type FieldError,
  type FilterGroup,
  type FilterRecords,
  type Id,
  type PresetId,
  type PresetView,
  type Validated,
} from '@tdl/domain';
import type { EditOptions } from '@tdl/sync';
import { savedPresetsInOrder } from '../shell/navigation.ts';
import { defaultFilterOf, sameFilter } from './filter-builder.ts';
import { inTurn, resetPresetChanges, type QueueController } from './setting-changes.ts';

// Making, changing and deleting saved presets (Filtering and sorting). Each takes its turn with the
// other changes to settings, so it goes by what the user sees, and is called inside `undo.edit`, so
// one Undo takes back all of it. They are always the account's settings.

export type SavedController = QueueController &
  Pick<AppController, 'setAccountSetting' | 'deviceOverride'>;

type Write = (field: string, value: unknown) => Promise<void>;

/** Writes to the account. A refusal throws, so that `undo.edit` takes back what was written before it. */
function writer(controller: SavedController, options: EditOptions): Write {
  return async (field, value) => {
    const result = await controller.setAccountSetting(field, value, options);
    if (!result.ok) throw new Error(`${field}: ${result.errors[0]?.code ?? 'unknown'}`);
  };
}

const done: Validated<void> = { ok: true, value: undefined };
const refused = (field: string, code: FieldError['code']): { ok: false; errors: FieldError[] } => ({
  ok: false,
  errors: [{ field, code }],
});
const gone = refused('preset', 'not-found');

/** The view of a new saved preset whose builder says `filter`: the base's own, or `filter` in place of its quick filters. */
export function newSavedView(
  base: BasePreset,
  filter: FilterGroup | null,
  records: FilterRecords,
): PresetView {
  const view = defaultPresetView(base);
  if (sameFilter(filter, defaultFilterOf(base, records))) return view;
  // Next up is a quick filter too, which the advanced filter takes over from.
  return { ...view, showBlocked: true, filterAdvanced: filter };
}

/** Its title comes last: without one it isn't there, so it never shows half made. */
async function create(
  controller: SavedController,
  write: Write,
  { title, base, view }: { title: string; base: BasePreset; view: PresetView },
  before: () => Promise<void>,
): Promise<Id> {
  const id = newId();
  const settings = controller.settings();
  const shown = savedPresetsInOrder(settings).map((other) => other.id);
  await write(savedField(id, 'base'), base);
  await write(savedField(id, 'view'), view);
  // Those shown after the ones in the order stay before the new one.
  await write('savedOrder', [...new Set([...settings.savedOrder, ...shown]), id]);
  await before();
  await write(savedField(id, 'title'), title);
  return id;
}

/** Makes one from nothing (the New filter dialog). Gives its ID. */
export function createSaved(
  controller: SavedController,
  input: { title: string; base: BasePreset; view: PresetView },
  options: EditOptions,
): Promise<Validated<Id>> {
  return inTurn(controller, async () => {
    const valid = validateListInput({ title: input.title });
    if (!valid.ok) return valid;
    const write = writer(controller, options);
    const made = { ...input, title: valid.value.title };
    return { ok: true, value: await create(controller, write, made, () => Promise.resolve()) };
  });
}

/**
 * Keeps a preset's filters and sorts as a new saved one, and puts that preset back to its defaults,
 * as its changes live on in the new one. Values of the device's own are left: Undo can't bring them
 * back. Gives the new one's ID.
 */
export function saveAsNew(
  controller: SavedController,
  preset: PresetId,
  title: string,
  options: EditOptions,
): Promise<Validated<Id>> {
  return inTurn(controller, async () => {
    const valid = validateListInput({ title });
    if (!valid.ok) return valid;
    const settings = controller.settings();
    const base = baseOf(settings, preset);
    if (base === null) return gone;
    const write = writer(controller, options);
    const made = { title: valid.value.title, base, view: presetView(settings, preset) };
    const id = await create(controller, write, made, async () => {
      for (const { field, value } of resetPresetChanges(settings, preset)) {
        if (controller.deviceOverride(field) === undefined) await write(field, value);
      }
    });
    return { ok: true, value: id };
  });
}

/** Makes a saved preset's view as it is now what was saved. Writes nothing if it is already. */
export function saveChanges(
  controller: SavedController,
  id: Id,
  options: EditOptions,
): Promise<Validated<void>> {
  return inTurn(controller, async () => {
    const settings = controller.settings();
    if (!settings.saved.has(id)) return gone;
    const preset = savedPresetId(id);
    const [now, saved] = [presetView(settings, preset), defaultViewOf(settings, preset)];
    const properties = Object.keys(now) as (keyof PresetView)[];
    if (properties.every((property) => sameViewValue(property, now, saved))) return done;
    await writer(controller, options)(savedField(id, 'view'), now);
    return done;
  });
}

export function renameSaved(
  controller: SavedController,
  id: Id,
  title: string,
  options: EditOptions,
): Promise<Validated<void>> {
  return inTurn(controller, async () => {
    const valid = validateListInput({ title });
    if (!valid.ok) return valid;
    return controller.setAccountSetting(savedField(id, 'title'), valid.value.title, options);
  });
}

/** For good, with no history. Its other settings stay, so that Undo brings it back as it was. */
export function deleteSaved(
  controller: SavedController,
  id: Id,
  options: EditOptions,
): Promise<Validated<void>> {
  return inTurn(controller, () =>
    controller.setAccountSetting(savedField(id, 'deleted'), true, options),
  );
}
