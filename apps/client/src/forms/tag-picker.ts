import type { UndoController } from '@tdl/app-core';
import {
  newId,
  sameTitle,
  titleKey,
  validateListInput,
  type Id,
  type TitlePart,
  type Validated,
} from '@tdl/domain';
import type { EditOptions, Replica } from '@tdl/sync';
import type { TagChip } from '../display/task-display.ts';
import { tagIcon } from '../shell/list-icons.ts';
import { notices } from '../shell/notices.ts';
import { failureKey } from './account-forms.ts';

// The tag picker (Tags spec), in task detail and in the create dialog: what it lists, what the
// user has ticked, and saving it. TagPicker.vue only shows this and passes the keys on.

/** What the user changed in the picker, never the whole set, so a tag added elsewhere meanwhile stays. */
export interface TagChanges {
  add: Id[];
  remove: Id[];
  /** Titles of tags to make, then add. */
  create: string[];
}

/** The picker's ticks while it's open. */
export class TagSelection {
  private readonly initial: ReadonlySet<Id>;
  private readonly toggled = new Set<Id>();
  private titles: string[] = [];

  constructor(initial: ReadonlySet<Id>) {
    this.initial = new Set(initial);
  }

  /** Ticks or unticks a tag; twice is no change. */
  toggle(tagId: Id): void {
    if (!this.toggled.delete(tagId)) this.toggled.add(tagId);
  }

  /** A new tag, chosen at once; it's made when the choice is saved. */
  create(title: string): void {
    if (!this.titles.some((other) => sameTitle(other, title))) this.titles.push(title);
  }

  /** Unticks a new tag, which then won't be made. */
  drop(title: string): void {
    this.titles = this.titles.filter((other) => other !== title);
  }

  /** The titles of the new tags. */
  created(): readonly string[] {
    return this.titles;
  }

  isChosen(tagId: Id): boolean {
    return this.initial.has(tagId) !== this.toggled.has(tagId);
  }

  /** What to save, or null when nothing changed. */
  changes(): TagChanges | null {
    if (this.toggled.size === 0 && this.titles.length === 0) return null;
    const toggled = [...this.toggled];
    return {
      add: toggled.filter((id) => !this.initial.has(id)),
      remove: toggled.filter((id) => this.initial.has(id)),
      create: [...this.titles],
    };
  }
}

/** What the picker is opened with. */
export interface TagEdit {
  selection: TagSelection;
  /** Saves its changes, null for none, as it closes. False if they couldn't be saved. */
  save: (changes: TagChanges | null) => Promise<boolean>;
  /** Whether the tags can still be changed: the picker closes when they can't. Left out: always. */
  editable?: () => boolean;
}

const matches = (title: string, query: string): boolean =>
  titleKey(title).includes(titleKey(query.trim()));

/**
 * The tags whose title has `query` anywhere in it, ignoring case, and the title to offer to
 * create: what was typed, unless a tag has that title or none can.
 */
export function tagOptions(
  tags: readonly TagChip[],
  query: string,
): { shown: TagChip[]; create: string | null } {
  const valid = validateListInput({ title: query });
  const taken = valid.ok && tags.some((tag) => sameTitle(tag.title, valid.value.title));
  return {
    shown: tags.filter((tag) => matches(tag.title, query)),
    create: valid.ok && !taken ? valid.value.title : null,
  };
}

/** The translation key of why no tag can have the title typed, or null if one can or none is typed. */
export function titleError(query: string): string | null {
  return query.trim() === '' ? null : failureKey(validateListInput({ title: query }));
}

/** Which of the tags with the same title one is, as only their colour and icon tell them apart. */
export interface TitlePlace {
  index: number;
  count: number;
}

/** The tag's place among all those with its title, ignoring case, or null for the only one. */
function placeOf(tag: TagChip, tags: readonly TagChip[]): TitlePlace | null {
  const same = tags.filter((other) => sameTitle(other.title, tag.title));
  if (same.length < 2) return null;
  return { index: same.findIndex((other) => other.id === tag.id) + 1, count: same.length };
}

/** A row of the picker: a tag, one typed here that isn't made yet, or the offer to create one. */
export type PickerRow =
  | { kind: 'tag'; key: string; tag: TagChip; chosen: boolean; place: TitlePlace | null }
  | { kind: 'new'; key: string; title: string }
  | { kind: 'create'; key: string; title: string };

export function pickerRows(
  tags: readonly TagChip[],
  selection: TagSelection,
  query: string,
): PickerRow[] {
  const { shown, create } = tagOptions(tags, query);
  const rows: PickerRow[] = shown.map((tag) => ({
    kind: 'tag',
    key: tag.id,
    tag,
    chosen: selection.isChosen(tag.id),
    place: placeOf(tag, tags),
  }));
  const created = selection.created();
  for (const title of created) {
    if (matches(title, query)) rows.push({ kind: 'new', key: `new:${title}`, title });
  }
  if (create !== null && !created.some((title) => sameTitle(title, create))) {
    rows.push({ kind: 'create', key: 'create', title: create });
  }
  return rows;
}

const titleOf = (row: PickerRow): string => (row.kind === 'tag' ? row.tag.title : row.title);

/**
 * The row Enter picks from the search box: the tag with the title typed, else the first row. None
 * when nothing is typed, so Enter then changes nothing.
 */
export function enterRow(rows: readonly PickerRow[], query: string): PickerRow | null {
  const typed = query.trim();
  if (typed === '') return null;
  const exact = rows.find((row) => row.kind !== 'create' && sameTitle(titleOf(row), typed));
  return exact ?? rows[0] ?? null;
}

/**
 * Where a key moves focus among `count` rows, from `index`: -1 is the search box, above the first.
 * Null for a key that doesn't move it.
 */
export function movePick(index: number, count: number, key: string): number | null {
  if (key === 'ArrowDown') return Math.min(index + 1, count - 1);
  if (index === -1) return null;
  if (key === 'ArrowUp') return index - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/**
 * Makes the changes to a task's tags as part of the action in `options`. A tag that was deleted, or
 * that the user can no longer see, is skipped. A new tag whose title another has by now (one that
 * synced meanwhile, or made for a task just before) is that one. Every change starts at once, so its write is under way
 * even if the page is about to go.
 */
export async function applyTagChanges(
  replica: Replica,
  taskId: Id,
  changes: TagChanges,
  options: EditOptions,
): Promise<Validated<void>> {
  const results = await Promise.all([
    ...changes.add.map((tagId) => replica.addTag(taskId, tagId, options)),
    ...changes.remove.map((tagId) => replica.removeTag(taskId, tagId, options)),
    ...changes.create.flatMap((title): Promise<Validated<unknown>>[] => {
      const existing = replica.tagTitled(title);
      if (existing !== null) return [replica.addTag(taskId, existing, options)];
      const id = newId();
      return [
        replica.createTag({ title }, { ...options, id }),
        replica.addTag(taskId, id, options),
      ];
    }),
  ]);
  const refused = results.find((result) => !result.ok && result.errors[0]?.field !== 'tagId');
  return refused?.ok === false ? refused : { ok: true, value: undefined };
}

/**
 * Saves the picker's changes to a task as one held edit with an Undo notice, the tags created in
 * it included. If the task can't be changed any more, none of it happens.
 */
export async function saveTags(
  undo: UndoController,
  replica: Replica,
  taskId: Id,
  changes: TagChanges,
): Promise<Validated<void>> {
  const title = replica.state().tasks.get(taskId)?.title ?? '';
  let action: EditOptions = {};
  const result = await undo.edit(notices.tagsChanged(title), (options) => {
    action = options;
    return applyTagChanges(replica, taskId, changes, options);
  });
  const held = undo.held();
  if (!result.ok && held?.kind === 'edit' && held.action === action.action) await undo.undo();
  return result;
}

const NONE: TagChanges = { add: [], remove: [], create: [] };

/** The tags chosen, and those typed in the title, each once; null for no tags. */
export function withTypedTags(
  chosen: TagChanges | null,
  parts: readonly TitlePart[],
): TagChanges | null {
  const typed = parts.flatMap((part) => (part.kind === 'tag' ? [part.name] : []));
  if (typed.length === 0) return chosen;
  const { add, remove, create } = chosen ?? NONE;
  const titles = [...create];
  for (const name of typed) {
    if ('create' in name && !titles.some((title) => sameTitle(title, name.create))) {
      titles.push(name.create);
    }
  }
  const ids = typed.flatMap((name) => ('id' in name ? [name.id] : []));
  return { add: [...new Set([...add, ...ids])], remove, create: titles };
}

/** A tag's chip in the create dialog. */
export interface ChosenTagChip {
  key: string;
  title: string;
  icon: string;
  color: string | undefined;
  /** Null for one that is made with the task. */
  tagId: Id | null;
  /** Where it's typed in the title, or null for one that was picked. */
  typed: TitlePart | null;
}

/** The chips of the tags chosen or typed that are in `tags`, in its order, then of the new ones. */
export function chosenTagChips(
  tags: readonly TagChip[],
  chosen: TagChanges | null,
  parts: readonly TitlePart[],
): ChosenTagChip[] {
  const { add, create } = withTypedTags(chosen, parts) ?? NONE;
  const typedAs = (is: (name: { id: Id } | { create: string }) => boolean): TitlePart | null =>
    parts.find((part) => part.kind === 'tag' && is(part.name)) ?? null;
  return [
    ...tags
      .filter((tag) => add.includes(tag.id))
      .map(({ id, title, icon, color }) => ({
        key: id,
        title,
        icon,
        color,
        tagId: id,
        typed: typedAs((name) => 'id' in name && name.id === id),
      })),
    ...create.map((title) => ({
      key: `new:${title}`,
      title,
      icon: tagIcon(''),
      color: undefined,
      tagId: null,
      typed: typedAs((name) => 'create' in name && sameTitle(name.create, title)),
    })),
  ];
}

/** The tags chosen in the create dialog for the next task. */
export class ChosenTags {
  /** The tags of the page the dialog was opened from: every task added there starts with them. */
  private page: readonly Id[] = [];
  private chosen: TagChanges = NONE;
  /** Whether the user has changed them since the last task was added. */
  private touched = false;

  /** The dialog opened: with its page's tags, and those only the first task starts with. */
  reset(page: readonly Id[], first: readonly Id[]): void {
    this.page = page;
    this.chosen = { add: [...new Set([...page, ...first])], remove: [], create: [] };
    this.touched = false;
  }

  /**
   * The picker's ticks: what's chosen or typed in the title (`parts`) so far, so its changes are the
   * whole choice.
   */
  selection(parts: readonly TitlePart[] = []): TagSelection {
    const { add, create } = withTypedTags(this.chosen, parts) ?? NONE;
    const selection = new TagSelection(new Set());
    for (const id of add) selection.toggle(id);
    for (const title of create) selection.create(title);
    return selection;
  }

  /**
   * The picker closed, with the changes of a `selection(parts)`. Returns the parts whose tag was
   * unticked, to be left in the title as text. Those still ticked count as typed, not as chosen here.
   */
  choose(changes: TagChanges | null, parts: readonly TitlePart[] = []): TitlePart[] {
    const { add, remove, create } = changes ?? NONE;
    const typed = withTypedTags(null, parts) ?? NONE;
    const has = (titles: readonly string[], title: string): boolean =>
      titles.some((other) => sameTitle(other, title));
    const next: TagChanges = {
      add: add.filter((id) => this.chosen.add.includes(id) || !typed.add.includes(id)),
      remove,
      create: create.filter((title) => has(this.chosen.create, title) || !has(typed.create, title)),
    };
    if (JSON.stringify(next) !== JSON.stringify(this.chosen)) {
      this.chosen = next;
      this.touched = true;
    }
    return parts.filter(
      (part) =>
        part.kind === 'tag' &&
        !('id' in part.name ? add.includes(part.name.id) : has(create, part.name.create)),
    );
  }

  remove(tagId: Id): void {
    this.choose({ ...this.chosen, add: this.chosen.add.filter((id) => id !== tagId) });
  }

  /** Drops a new tag, which then won't be made. */
  drop(title: string): void {
    this.choose({ ...this.chosen, create: this.chosen.create.filter((t) => t !== title) });
  }

  /** What to give the new task, or null for no tags. */
  changes(): TagChanges | null {
    const { add, create } = this.chosen;
    return add.length === 0 && create.length === 0 ? null : this.chosen;
  }

  /** The tags for the task being added; the next one starts with the page's only. */
  take(): TagChanges | null {
    const taken = this.changes();
    this.reset(this.page, []);
    return taken;
  }

  /** The task wasn't added: its tags come back, unless others were chosen meanwhile. */
  restore(taken: TagChanges | null): void {
    if (!this.touched) this.chosen = taken ?? NONE;
  }
}
