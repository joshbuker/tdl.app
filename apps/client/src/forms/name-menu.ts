import { sameTitle, titleKey, validateListInput, type Id } from '@tdl/domain';

// The menu of lists or tags that opens while a name is typed after "#" or "@" (Natural-language
// entry spec): what it lists, and what the keys do. NameMenu.vue only shows this.

/** A list or tag the menu can offer; `owner` is the name of whoever shares it, null for the user's own. */
export interface NameOption {
  id: Id;
  title: string;
  icon: string;
  color: string | undefined;
  owner: string | null;
}

export type NameRow = ({ kind: 'existing' } & NameOption) | { kind: 'create'; title: string };

/**
 * The names that have `query` in them, ignoring case: the user's own first, and of those the ones
 * that start with it; then the offer to create it, unless a name has that title or none can, or
 * `creates` is false. `options` are in the user's order.
 */
export function nameRows(options: readonly NameOption[], query: string, creates = true): NameRow[] {
  const typed = titleKey(query);
  const isPastName = options.some(({ title }) => goesOnAfter(typed, titleKey(title)));
  const starts = (option: NameOption): boolean => titleKey(option.title).startsWith(typed);
  const existing = options
    // Once a full name was typed, the text after it is the title's, unless a longer name fits.
    .filter((option) =>
      isPastName
        ? starts(option) || sameTitle(option.title, query.trimEnd())
        : titleKey(option.title).includes(typed),
    )
    .map((option): NameRow => ({ kind: 'existing', ...option }));
  if (query === '') return existing;
  const order = (row: NameRow): number =>
    row.kind === 'create' ? 0 : (row.owner === null ? 0 : 2) + (starts(row) ? 0 : 1);
  existing.sort((a, b) => order(a) - order(b));
  const title = isPastName || !creates ? null : titleToCreate(options, query);
  return title === null ? existing : [...existing, { kind: 'create', title }];
}

/** Whether what was typed is a full name and more: a space or punctuation, and what comes after. */
function goesOnAfter(typed: string, name: string): boolean {
  const rest = typed.startsWith(name) ? typed.slice(name.length) : '';
  return rest !== '' && /^\p{P}*(?:\s|$)/u.test(rest);
}

/** A new name ends at a space here, as the rest of the title follows; the pickers take one with spaces. */
function titleToCreate(options: readonly NameOption[], query: string): string | null {
  const valid = validateListInput({ title: query });
  if (!valid.ok || /\s/.test(query)) return null;
  const { title } = valid.value;
  return options.some((option) => sameTitle(option.title, title)) ? null : title;
}

/** How many names are exactly what was typed, a space after it aside. */
function countNamed(rows: readonly NameRow[], query: string): number {
  const name = query.trimEnd();
  return rows.filter((row) => row.kind === 'existing' && sameTitle(row.title, name)).length;
}

/** Whether another list or tag has the first row's name, so that choosing the first would be a guess. */
function isFirstShared([first, ...others]: readonly NameRow[]): boolean {
  if (first?.kind !== 'existing') return false;
  return others.some((row) => row.kind === 'existing' && sameTitle(row.title, first.title));
}

/**
 * The row chosen to start with, or null: none for a full unique name, when another row has the first
 * row's name (also with only part of it typed), or when only "create" is left.
 */
export function initialRow(rows: readonly NameRow[], query: string): number | null {
  if (rows[0]?.kind !== 'existing' || countNamed(rows, query) > 0) return null;
  return isFirstShared(rows) ? null : 0;
}

/**
 * What Enter does: picks the row, adds the task (a full unique name, or only "create" left), or waits
 * for a choice (several with the name typed, or with the first row's, and none chosen).
 */
export function enterAction(
  rows: readonly NameRow[],
  query: string,
  row: number | null,
): 'pick' | 'submit' | 'wait' {
  if (row !== null) return 'pick';
  const named = countNamed(rows, query);
  if (named === 1) return 'submit';
  return named > 1 || isFirstShared(rows) ? 'wait' : 'submit';
}

/**
 * Whether the menu shows: not once the caret is past a recognized name and no longer name matches,
 * nor when a space was typed and no name matches.
 */
export function menuOpen(rows: readonly NameRow[], query: string): boolean {
  return /\s$/.test(query) ? rows.length > countNamed(rows, query) : rows.length > 0;
}

/** The row an arrow key moves to, stopping at both ends; from none, the first or the last. */
export function moveRow(rows: readonly NameRow[], from: number | null, by: 1 | -1): number {
  const last = rows.length - 1;
  if (from === null) return by === 1 ? 0 : last;
  return Math.min(Math.max(from + by, 0), last);
}

/** The id of a row's element, for the title's `aria-activedescendant`. */
export const nameRowId = (menuId: string, row: number): string => `${menuId}-${row}`;
