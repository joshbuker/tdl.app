import {
  orderLists,
  type AmbiguousName,
  type DateInputContext,
  type Id,
  type TitlePart,
} from '@tdl/domain';
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { peopleLabel, SHARE_PEOPLE_KEYS } from '../display/sharing-display.ts';
import type { DetailList, ListOwner } from '../display/task-detail-display.ts';
import { allTagChips } from '../display/task-display.ts';
import { weekStartOf } from '../display/week-start.ts';
import {
  enterAction,
  initialRow,
  menuOpen,
  moveRow,
  nameRows,
  type NameOption,
  type NameRow,
} from '../forms/name-menu.ts';
import type { TitleDraft, TitleDraftState, TypingKind } from '../forms/title-draft.ts';
import { useDevice, useSettings } from './useApp.ts';
import { useClock } from './useClock.ts';

// A title being typed, with the details recognized in it (Natural-language entry spec): what the
// text means where the task is, and the menu of lists or tags. TitleBox.vue types into it and draws
// it, NameMenu.vue shows its menu, and the dialog around them reads its parts. The rules are in
// forms/title-draft.ts and forms/name-menu.ts.

/** The last change to the text or to what counts in it, for the box that draws them. */
export interface TitleChange {
  /** Made by the app (a reset, a pick, an undo) rather than typed, so the box has yet to show it. */
  byApp: boolean;
  /** Where the caret goes, or null to leave it where it is. */
  caret: number | null;
}

/** The menu of lists or tags while it's open. */
export interface NameMenuView {
  kind: 'list' | 'tag';
  start: number;
  end: number;
  query: string;
  rows: NameRow[];
  /** The row chosen, or null for none. */
  row: number | null;
}

export interface TitleReading {
  parts: TitlePart[];
  /** Names that several lists or tags have, which wait for the user to pick one. */
  ambiguous: AmbiguousName[];
  /** The title without the parts. */
  title: string;
}

export interface TitleDetails {
  text: ComputedRef<string>;
  reading: ComputedRef<TitleReading>;
  change: Readonly<ShallowRef<TitleChange>>;
  /** Where the caret is in the box: null when it isn't there, or text is selected. */
  caret: Readonly<ShallowRef<number | null>>;
  menu: ComputedRef<NameMenuView | null>;
  /** The box says where the caret is. */
  moveCaret: (at: number | null) => void;
  /** The box's new text (see `TitleDraft.type`). */
  type: (text: string, caret: number | null, kind: TypingKind) => void;
  endComposition: () => void;
  undo: () => void;
  redo: () => void;
  /** Leaves a part's words in the title. */
  dismiss: (part: { start: number; end: number }) => void;
  /** A chip picked this kind, so what's typed for it so far is text. */
  overrule: (kind: 'schedule' | 'deadline' | 'prioritize' | 'list') => void;
  reset: (text: string, old: boolean) => void;
  snapshot: () => TitleDraftState;
  restore: (state: TitleDraftState) => void;
  /** Chooses the menu's next or previous row. */
  move: (by: 1 | -1) => void;
  /** Picks a row of the menu: its name goes in the text. */
  pick: (row: number) => void;
  /** Closes the menu alone. A name that several have is then text; any other still counts. */
  leaveMenu: () => void;
  /** What Enter does while the menu is open (see `enterAction`). */
  enter: () => 'pick' | 'submit' | 'wait';
  /**
   * Whether a name that several have still waits for a choice. If so, the menu opens there, for
   * the box to be given focus.
   */
  askWhich: () => boolean;
}

export interface TitleDetailsOptions {
  draft: TitleDraft;
  /** The lists the task can go to, in the user's order. */
  lists: () => readonly NameOption[];
  tags: () => readonly NameOption[];
  /** Whether the task can go to a new list, so that one is offered. */
  createsLists: () => boolean;
  dates: () => DateInputContext;
  /** Whether a repeat can be set: not on a task that is or will be linked. */
  repeats: () => boolean;
  /** Whether anything is recognized: the setting. */
  recognizes: () => boolean;
}

/** A row by what it is rather than its place, as others may come and go around it. */
const rowKey = (row: NameRow): string => (row.kind === 'existing' ? row.id : 'create');

/** `useTitleDetails` with everything it reads given. */
export function titleDetails(options: TitleDetailsOptions): TitleDetails {
  const { draft } = options;
  // The draft isn't reactive, as Vue would watch every letter's marks: this changes when it does.
  const change = shallowRef<TitleChange>({ byApp: true, caret: null });
  const caret = shallowRef<number | null>(null);

  const text = computed(() => {
    void change.value;
    return draft.text;
  });

  const reading = computed<TitleReading>(() => {
    void change.value;
    if (!options.recognizes()) return { parts: [], ambiguous: [], title: draft.text };
    return draft.read({
      lists: options.lists(),
      tags: options.tags(),
      dates: options.dates(),
      repeats: options.repeats(),
    });
  });

  /** The row the user moved to, for the name typed then. */
  const moved = shallowRef<{ name: string; row: string } | null>(null);
  const nameKey = (at: { start: number; query: string }): string => `${at.start} ${at.query}`;

  const menu = computed<NameMenuView | null>(() => {
    void change.value;
    if (caret.value === null || !options.recognizes()) return null;
    const name = draft.nameAt(caret.value);
    if (name === null) return null;
    const rows =
      name.kind === 'list'
        ? nameRows(options.lists(), name.query, options.createsLists())
        : nameRows(options.tags(), name.query);
    if (!menuOpen(rows, name.query)) return null;
    const at = moved.value?.name === nameKey(name) ? moved.value.row : null;
    const index = rows.findIndex((row) => rowKey(row) === at);
    return { ...name, rows, row: index === -1 ? initialRow(rows, name.query) : index };
  });

  const byApp = (at: number | null): void => {
    change.value = { byApp: true, caret: at };
  };

  return {
    text,
    reading,
    change,
    caret,
    menu,
    moveCaret(at) {
      caret.value = at;
    },
    type(typed, at, kind) {
      draft.type(typed, at, kind);
      change.value = { byApp: false, caret: null };
    },
    endComposition: () => {
      draft.endComposition();
    },
    undo() {
      if (draft.undo()) byApp(draft.caret);
    },
    redo() {
      if (draft.redo()) byApp(draft.caret);
    },
    dismiss(part) {
      draft.dismiss(part, caret.value);
      byApp(draft.caret);
    },
    overrule(kind) {
      draft.overrule(kind);
      byApp(null);
    },
    reset(next, old) {
      draft.reset(next, old);
      byApp(draft.caret);
    },
    snapshot: () => draft.snapshot(),
    restore(state) {
      draft.restore(state);
      byApp(draft.caret);
    },
    move(by) {
      const open = menu.value;
      if (open === null) return;
      const row = open.rows[moveRow(open.rows, open.row, by)];
      if (row !== undefined) moved.value = { name: nameKey(open), row: rowKey(row) };
    },
    pick(index) {
      const row = menu.value?.rows[index];
      if (menu.value === null || row === undefined) return;
      const name = row.kind === 'create' ? { create: row.title } : { id: row.id, title: row.title };
      draft.pick(menu.value, name);
      byApp(draft.caret);
    },
    leaveMenu() {
      const open = menu.value;
      if (open === null || caret.value === null) return;
      const shared = reading.value.ambiguous.find(({ start }) => start === open.start);
      if (shared === undefined) draft.closeMenu(caret.value);
      else draft.dismiss(shared, caret.value);
      byApp(null);
    },
    enter: () =>
      menu.value === null
        ? 'submit'
        : enterAction(menu.value.rows, menu.value.query, menu.value.row),
    askWhich() {
      const [shared] = reading.value.ambiguous;
      if (shared === undefined) return false;
      draft.openMenu(shared);
      byApp(shared.end);
      return true;
    },
  };
}

/**
 * The details of a title typed into `draft`: read with the user's tags, clock, week start and
 * setting. `schedule` is the date the task has so far, as stored, which "every week" takes its day
 * and time from. `createsLists`: as in `TitleDetailsOptions`; a new list is offered when left out.
 */
export function useTitleDetails(options: {
  draft: TitleDraft;
  lists: () => readonly DetailList[];
  createsLists?: () => boolean;
  schedule: () => string | null;
  repeats: () => boolean;
}): TitleDetails {
  const device = useDevice();
  const settings = useSettings();
  const { now, timeZone } = useClock();
  const { t, locale } = useI18n();

  const ownerName = (owner: ListOwner): string => {
    const label = peopleLabel(owner.person, false, 'short', SHARE_PEOPLE_KEYS);
    return 'key' in label ? t(label.key) : label.text;
  };
  const inOrder = <T extends { id: Id; title: string }>(all: readonly T[]): T[] =>
    orderLists([...all], settings.value.listOrder);
  const lists = computed(() =>
    inOrder(options.lists()).map(({ id, title, icon, color, owner }): NameOption => {
      return { id, title, icon, color, owner: owner === null ? null : ownerName(owner) };
    }),
  );
  const tags = computed(() =>
    device.value === null
      ? []
      : allTagChips(device.value, settings.value.tagOrder).map(
          ({ id, title, icon, color }): NameOption => ({ id, title, icon, color, owner: null }),
        ),
  );

  return titleDetails({
    draft: options.draft,
    lists: () => lists.value,
    tags: () => tags.value,
    createsLists: options.createsLists ?? (() => true),
    dates: () => ({
      now: now.value,
      timeZone: timeZone.value,
      weekStart: weekStartOf(settings.value.weekStart, locale.value),
      schedule: options.schedule(),
    }),
    repeats: options.repeats,
    recognizes: () => settings.value.recognizeInTitles,
  });
}
