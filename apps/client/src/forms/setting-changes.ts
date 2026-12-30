import type { AppController } from '@tdl/app-core';
import {
  DEFAULT_PRESET_VIEW,
  DEFAULT_SETTINGS,
  MAX_FILTER_IDS,
  defaultDirection,
  defaultViewOf,
  presetField,
  presetView,
  sameViewValue,
  type FilterGroup,
  type FilterKind,
  type FilterRecords,
  type Id,
  type PresetFilters,
  type PresetId,
  type PresetView,
  type Settings,
  type Sort,
  type SortKey,
  type TagFilter,
  type Validated,
} from '@tdl/domain';
import type { TagMode } from '../display/filter-display.ts';
import type { SettingsMode } from '../display/settings-display.ts';
import { presetPath } from '../shell/navigation.ts';
import { errorKey } from './account-forms.ts';
import {
  draftConditions,
  filterOf,
  filterShown,
  sameFilter,
  type DraftGroup,
} from './filter-builder.ts';

// Writing settings, and turning a refusal or failure into the translation key of an error to show.
// Changes made in Settings go where its mode says (saveSettings); changes made outside Settings (the
// page switcher, the show/hide toggles, the quick filters, the sorts, Reset) go where their
// effective value comes from (changeSettings, through AppController.changeSetting). Those of a
// preset's page take turns (queueSettings).

export type SettingChange = { field: string; value: unknown };

/** Why one more list or tag was refused. */
export const FILTER_FULL_KEY = 'quickFilters.full';

/** Whether a change gives a List or Tags filter more than it can hold. */
function overfills({ field, value }: SettingChange): boolean {
  if (!/\.filter(Lists|Tags)$/.test(field)) return false;
  const ids = Array.isArray(value) ? value : (value as { tagIds?: unknown[] } | null)?.tagIds;
  return ids !== undefined && ids.length > MAX_FILTER_IDS;
}

/** Writes the changes in order with `write`, stopping at the first that fails. Returns its error key, or null. */
async function writeAll(
  changes: readonly SettingChange[],
  write: (field: string, value: unknown) => Promise<Validated<void>>,
): Promise<string | null> {
  for (const change of changes) {
    try {
      const result = await write(change.field, change.value);
      if (!result.ok) {
        return overfills(change) ? FILTER_FULL_KEY : errorKey(result.errors[0]?.code ?? 'unknown');
      }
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

/** What to write, worked out from the settings as they are when its turn comes. */
export type SettingUpdate = (settings: Settings) => readonly SettingChange[];

export type QueueController = Pick<AppController, 'changeSetting' | 'settings'>;

/** The last turn asked for, by controller. It never rejects. */
const lastTurns = new WeakMap<object, Promise<unknown>>();

/** Runs changes to settings once those asked for before have settled. One that fails doesn't stop the next. */
export function inTurn<T>(controller: QueueController, run: () => Promise<T>): Promise<T> {
  const before = lastTurns.get(controller) ?? Promise.resolve();
  const result = before.then(run);
  lastTurns.set(
    controller,
    result.catch(() => undefined),
  );
  return result;
}

/**
 * `changeSettings`, one update at a time. The settings show a change only once it's stored, so an
 * update that goes by the value now (ticking one more list) reads it after the one before has
 * settled; read at the tap, quick taps would overwrite each other.
 */
export function queueSettings(
  controller: QueueController,
  update: SettingUpdate,
): Promise<string | null> {
  return inTurn(controller, async () => {
    try {
      return await changeSettings(controller, update(controller.settings()));
    } catch (error) {
      console.error(error);
      return errorKey('unknown');
    }
  });
}

/** Changes one property of a preset's view, going by the view as it is then. */
export function viewUpdate<K extends keyof PresetView>(
  preset: PresetId,
  property: K,
  next: (view: PresetView) => PresetView[K],
): SettingUpdate {
  return (settings) => [
    { field: presetField(preset, property), value: next(presetView(settings, preset)) },
  ];
}

const FILTER_PROPERTIES: Record<FilterKind, keyof PresetFilters> = {
  list: 'filterLists',
  tags: 'filterTags',
  deadline: 'filterDeadline',
  fits: 'filterFits',
};

/** Turns a filter off (its chip's ✕), whatever is stored in it. */
export function clearFilter(preset: PresetId, kind: FilterKind): SettingUpdate {
  const property = FILTER_PROPERTIES[kind];
  return viewUpdate(preset, property, () => DEFAULT_PRESET_VIEW[property]);
}

// What a tap in a filter's menu stores, from what is stored now. Lists and tags that are gone from
// the device stay in it, so restoring one brings it back.

/** Ticks or unticks a list. */
export function toggleListFilter(stored: readonly Id[], id: Id): Id[] {
  return stored.includes(id) ? stored.filter((other) => other !== id) : [...stored, id];
}

/**
 * Ticks or unticks a row of the Tags menu: all the tags with its title (`ids`), so whichever comes
 * first in the user's order is among them. The first tag ticked replaces "No tags".
 */
export function toggleTagFilter(stored: TagFilter | null, ids: readonly Id[]): TagFilter | null {
  if (stored === null || stored.mode === 'untagged') return { mode: 'any', tagIds: [...ids] };
  const { mode, tagIds } = stored;
  const others = tagIds.filter((id) => !ids.includes(id));
  if (others.length === tagIds.length) return { mode, tagIds: [...tagIds, ...ids] };
  return others.length === 0 ? null : { mode, tagIds: others };
}

/** Ticks or unticks "No tags", which replaces any tags ticked. */
export function toggleUntagged(stored: TagFilter | null): TagFilter | null {
  return stored?.mode === 'untagged' ? null : { mode: 'untagged' };
}

/**
 * Ticks or unticks a row of the Tags menu. It keeps the Any, All or None stored when its turn
 * comes, which a tap just before may have changed; `picked` is for the first tag ticked, when none
 * is stored.
 */
export function tagToggleUpdate(
  preset: PresetId,
  ids: readonly Id[],
  picked: TagMode,
): SettingUpdate {
  return viewUpdate(preset, 'filterTags', ({ filterTags }) => {
    const next = toggleTagFilter(filterTags, ids);
    const first = filterTags === null || filterTags.mode === 'untagged';
    return first && next !== null && next.mode !== 'untagged' ? { ...next, mode: picked } : next;
  });
}

/**
 * Any, All or None, for the tags ticked when its turn comes: a tap just before may have ticked the
 * first. With none ticked there is nothing to store it in, so nothing is written.
 */
export function tagModeUpdate(preset: PresetId, mode: TagMode): SettingUpdate {
  return (settings) => {
    const { filterTags } = presetView(settings, preset);
    if (filterTags === null || filterTags.mode === 'untagged') return [];
    return [{ field: presetField(preset, 'filterTags'), value: { ...filterTags, mode } }];
  };
}

// What a tap in the Sort menu stores, from the sorts stored when its turn comes. One that has
// nothing to do by then writes nothing.

/** Changes a preset's sorts; `next` gives null for no change. */
function sortsUpdate(
  preset: PresetId,
  next: (sorts: readonly Sort[]) => Sort[] | null,
): SettingUpdate {
  return (settings) => {
    const value = next(presetView(settings, preset).sorts);
    return value === null ? [] : [{ field: presetField(preset, 'sorts'), value }];
  };
}

/** Adds a sort after the others, in the direction it starts with. */
export function addSort(preset: PresetId, by: SortKey): SettingUpdate {
  return sortsUpdate(preset, (sorts) =>
    sorts.some((sort) => sort.by === by)
      ? null
      : [...sorts, { by, direction: defaultDirection(by) }],
  );
}

export function removeSort(preset: PresetId, by: SortKey): SettingUpdate {
  return sortsUpdate(preset, (sorts) => {
    const others = sorts.filter((sort) => sort.by !== by);
    return others.length === sorts.length ? null : others;
  });
}

/** Moves a sort one place up (-1) or down (1). */
export function moveSort(preset: PresetId, by: SortKey, step: -1 | 1): SettingUpdate {
  return sortsUpdate(preset, (sorts) => {
    const from = sorts.findIndex((sort) => sort.by === by);
    const moved = sorts[from];
    const other = sorts[from + step];
    if (moved === undefined || other === undefined) return null;
    return sorts.map((sort) => (sort === moved ? other : sort === other ? moved : sort));
  });
}

/** Turns a sort round; dependency order can't be. */
export function turnSort(preset: PresetId, by: SortKey): SettingUpdate {
  return sortsUpdate(preset, (sorts) => {
    if (by === 'dependency' || !sorts.some((sort) => sort.by === by)) return null;
    return sorts.map((sort) =>
      sort.by === by ? { by, direction: sort.direction === 'asc' ? 'desc' : 'asc' } : sort,
    );
  });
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
 * What makes a preset's view as in `target`: only the properties that aren't yet, as a needless
 * write could overrule one made on another device.
 */
function changesTo(
  settings: Settings,
  preset: PresetId,
  target: Partial<PresetView>,
): SettingChange[] {
  const view = presetView(settings, preset);
  const wanted = { ...view, ...target };
  return (Object.keys(target) as (keyof PresetView)[])
    .filter((property) => !sameViewValue(property, view, wanted))
    .map((property) => ({ field: presetField(preset, property), value: target[property] }));
}

/** Every quick filter off, Next up not among them. */
function quickFiltersOff(): PresetFilters {
  const { filterLists, filterTags, filterDeadline, filterFits, filterMatch } = DEFAULT_PRESET_VIEW;
  return { filterLists, filterTags, filterDeadline, filterFits, filterMatch };
}

/**
 * Stores the builder's filter: the filter first, then every quick filter off, Next up included.
 * In that order the page never shows more in between: while the filter is on, they are ignored.
 */
export function advancedFilterUpdate(preset: PresetId, filter: FilterGroup | null): SettingUpdate {
  return (settings) => {
    const same = sameFilter(presetView(settings, preset).filterAdvanced, filter);
    return [
      ...(same ? [] : [{ field: presetField(preset, 'filterAdvanced'), value: filter }]),
      ...changesTo(settings, preset, { ...quickFiltersOff(), showBlocked: true }),
    ];
  };
}

/**
 * A change in the open builder. Until the advanced filter is on, the quick filters the builder shows
 * as conditions stay as they are, for as long as the finished conditions are the same ones, or there
 * are none yet. With every condition removed, the quick filters they came from go too.
 */
export function builderUpdate(
  preset: PresetId,
  draft: DraftGroup,
  records: FilterRecords,
): SettingUpdate {
  return (settings) => {
    const filter = filterOf(draft);
    if (presetView(settings, preset).filterAdvanced === null) {
      const waiting = filter === null && draftConditions(draft) > 0;
      if (waiting || sameFilter(filter, filterShown(settings, preset, records))) return [];
    }
    return advancedFilterUpdate(preset, filter)(settings);
  };
}

/**
 * "Reset" of a changed preset: every property that differs from its default (what was saved, for a
 * saved one), the page included. Filters for lists and tags that are gone are put back too, so none
 * comes back with them.
 */
export function resetPresetChanges(settings: Settings, preset: PresetId): SettingChange[] {
  return changesTo(settings, preset, defaultViewOf(settings, preset));
}

/**
 * Stores a preset's Reset, in turn. Gives why it couldn't (a translation key) or null, and the
 * default page's address if the preset remembered another by then, or null.
 */
export async function resetPreset(
  controller: QueueController,
  preset: PresetId,
): Promise<{ error: string | null; path: string | null }> {
  let path: string | null = null;
  const error = await queueSettings(controller, (settings) => {
    const { page } = defaultViewOf(settings, preset);
    if (presetView(settings, preset).page !== page) path = presetPath(preset, page);
    return resetPresetChanges(settings, preset);
  });
  return { error, path: error === null ? path : null };
}

/**
 * "Show them" on a page whose tasks are all hidden: the toggles on and the filters off, the
 * advanced one and the quick ones it takes over from. Not the defaults, which hide completed tasks:
 * it's there to show what is hidden.
 */
export function showHiddenChanges(settings: Settings, preset: PresetId): SettingChange[] {
  const shown = { showCompleted: true, showBlocked: true, showLater: true };
  return changesTo(settings, preset, { ...shown, ...quickFiltersOff(), filterAdvanced: null });
}

/** "Reset navigation": the pages shown, what the app opens on and the phone's tabs, as by default. */
export function resetNavigationChanges(): SettingChange[] {
  return [
    { field: 'pagesShown', value: DEFAULT_SETTINGS.pagesShown },
    { field: 'start', value: DEFAULT_SETTINGS.start },
    { field: 'tabs', value: DEFAULT_SETTINGS.tabs },
  ];
}
