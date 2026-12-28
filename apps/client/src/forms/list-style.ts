import {
  DEFAULT_LIST_ICON,
  listColor,
  validateField,
  type List,
  type Validated,
} from '@tdl/domain';

// A list's or tag's colour and icon being chosen (EntryStyleDialog): a palette swatch or a typed
// hex code, and an icon from the set. Saving writes what changed as one change, held with an Undo
// notice.

export interface ListStyle {
  /** The hex box: a palette colour, or what the user typed. */
  color: string;
  icon: string;
}

export type StyleChange = { field: 'color'; value: string } | { field: 'icon'; value: string };

/** What the dialog opens with: the colour and icon as shown, assigned or `defaultIcon` if none is chosen. */
export function initialStyle(
  list: Pick<List, 'id' | 'color' | 'icon'>,
  defaultIcon: string = DEFAULT_LIST_ICON,
): ListStyle {
  return { color: listColor(list), icon: list.icon === '' ? defaultIcon : list.icon };
}

/** The translation key of why the typed colour can't be saved, or null if it's a hex code. */
export function colorError(typed: string): string | null {
  return validateField('list', 'color', typed).ok ? null : 'listStyle.colorInvalid';
}

/** The colour to preview: the one typed while it's a hex code, else the list's own. */
export function previewColor(list: Pick<List, 'id' | 'color' | 'icon'>, style: ListStyle): string {
  return colorError(style.color) === null ? style.color : initialStyle(list).color;
}

/** The fields to write: those that differ from what's shown. Null while the colour isn't a hex code. */
export function styleChanges(
  list: Pick<List, 'id' | 'color' | 'icon'>,
  style: ListStyle,
  defaultIcon: string = DEFAULT_LIST_ICON,
): StyleChange[] | null {
  const color = validateField('list', 'color', style.color);
  if (!color.ok) return null;
  const shown = initialStyle(list, defaultIcon);
  const changes: StyleChange[] = [];
  if (color.value !== shown.color) changes.push({ field: 'color', value: color.value as string });
  if (style.icon !== shown.icon) changes.push({ field: 'icon', value: style.icon });
  return changes;
}

/** Writes the changes in turn (within one held action), stopping at the first that's refused. */
export async function saveStyle(
  changes: readonly StyleChange[],
  write: (field: StyleChange['field'], value: string) => Promise<Validated<void>>,
): Promise<Validated<void>> {
  for (const { field, value } of changes) {
    const result = await write(field, value);
    if (!result.ok) return result;
  }
  return { ok: true, value: undefined };
}
