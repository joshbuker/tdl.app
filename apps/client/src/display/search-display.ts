import { matchCommands, type TaskHit } from '@tdl/app-core';
import { listPresetId, savedPresetId, tagPresetId, type Id, type PresetId } from '@tdl/domain';
import type { Command } from '../shell/commands.ts';
import type { ListName, SavedName, TagName } from '../shell/navigation.ts';

// What search and the command palette, one box, show (Search tasks and Keyboard shortcuts specs):
// tasks, then lists, tags and saved presets, then commands, then "Add task ‹text›" last; opened empty, recent
// tasks and, on desktop, recent commands. On phones, commands show only when they match, without shortcuts.

/** A command with its label translated, so it can be matched against what's typed. */
export type LabelledCommand = Command & { label: string };

/** What a task row needs of a task: null for one not on the device. */
export interface SearchTaskInfo {
  title: string;
  /** Its list's name (Inbox for the default list), or null if it isn't on the device. */
  listTitle: string | null;
  done: boolean;
}

/** Parts of a text to mark, as [from, to) offsets. */
export type Ranges = [number, number][];

type NamedKind = 'list' | 'tag' | 'saved';

/** A list's, tag's or saved preset's row. */
interface NamedRow<Kind extends NamedKind> {
  kind: Kind;
  key: string;
  presetId: PresetId;
  title: string;
  titleRanges: Ranges;
  icon: string;
  /** Null for a saved preset, which has none. */
  color: string | null;
}

export type SearchRow =
  | {
      kind: 'task';
      key: string;
      taskId: Id;
      title: string;
      titleRanges: Ranges;
      listTitle: string | null;
      done: boolean;
      excerpt: TaskHit['excerpt'];
    }
  | NamedRow<'list'>
  | NamedRow<'tag'>
  | NamedRow<'saved'>
  | {
      kind: 'command';
      key: string;
      commandId: string;
      label: string;
      labelRanges: Ranges;
      shortcut: string | null;
      placeholder: boolean;
    }
  | { kind: 'addTask'; key: string; text: string; shortcut: string | null };

export interface SearchGroup {
  key:
    'recent' | 'recentTasks' | 'recentCommands' | 'tasks' | 'lists' | 'tags' | 'saved' | 'commands';
  labelKey: string;
  labelParams?: Record<string, string>;
  rows: SearchRow[];
  /** What the group says when it has no rows, or null if it isn't shown then. */
  emptyKey: string | null;
}

export interface SearchView {
  groups: SearchGroup[];
  /** Every row, in order: the arrow keys move through these. */
  rows: SearchRow[];
}

/** Recent items shown when opened empty. */
const RECENT_TASKS_SHOWN = 5;
const RECENT_COMMANDS_SHOWN = 3;

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[\n\r\p{Z}\p{P}]+/u)
    .filter((word) => word !== '');

/**
 * Where `text`'s words start words of `label`, to mark: the typed word's length at the start of
 * each word it starts (typos aren't marked; the index's own matches mark notes excerpts).
 */
export function matchedRanges(label: string, text: string): Ranges {
  const terms = words(text);
  if (terms.length === 0) return [];
  const ranges: Ranges = [];
  for (const match of label.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = match[0].toLowerCase();
    const length = Math.max(
      0,
      ...terms.filter((term) => word.startsWith(term)).map((t) => t.length),
    );
    if (length > 0) ranges.push([match.index, match.index + length]);
  }
  return ranges;
}

/** `text` cut into parts to mark and parts not to, in order; overlapping or outside ranges are skipped. */
export function markedParts(text: string, ranges: Ranges): { text: string; marked: boolean }[] {
  const parts: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (from < at || to > text.length || to <= from) continue;
    if (from > at) parts.push({ text: text.slice(at, from), marked: false });
    parts.push({ text: text.slice(from, to), marked: true });
    at = to;
  }
  if (at < text.length || parts.length === 0) parts.push({ text: text.slice(at), marked: false });
  return parts;
}

/** The row to select after `key` among `count` rows (wrapping), or null if the key isn't a move. */
export function moveSelection(index: number, count: number, key: string): number | null {
  if (count === 0) return null;
  if (key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowUp') return (index - 1 + count) % count;
  return null;
}

function taskRow(
  taskId: Id,
  info: SearchTaskInfo,
  text: string,
  excerpt: TaskHit['excerpt'],
): SearchRow {
  return {
    kind: 'task',
    key: `task:${taskId}`,
    taskId,
    title: info.title,
    titleRanges: matchedRanges(info.title, text),
    listTitle: info.listTitle,
    done: info.done,
    excerpt,
  };
}

function commandRow(command: LabelledCommand, text: string, phone: boolean): SearchRow {
  return {
    kind: 'command',
    key: `command:${command.id}`,
    commandId: command.id,
    label: command.label,
    labelRanges: matchedRanges(command.label, text),
    shortcut: phone ? null : command.shortcut,
    placeholder: command.placeholder,
  };
}

function recentGroups(
  recent: { taskIds: readonly Id[]; commandIds: readonly string[] },
  commands: readonly LabelledCommand[],
  phone: boolean,
  task: (id: Id) => SearchTaskInfo | null,
): SearchGroup[] {
  const tasks = recent.taskIds
    .flatMap((id) => {
      const info = task(id);
      return info === null ? [] : [taskRow(id, info, '', null)];
    })
    .slice(0, RECENT_TASKS_SHOWN);
  const groups: SearchGroup[] = [];
  if (tasks.length > 0) {
    groups.push({
      key: phone ? 'recent' : 'recentTasks',
      labelKey: phone ? 'search.recent' : 'search.recentTasks',
      rows: tasks,
      emptyKey: null,
    });
  }
  if (phone) return groups;
  const byId = new Map(commands.map((command) => [command.id, command]));
  const used = recent.commandIds
    .flatMap((id) => {
      const command = byId.get(id);
      return command === undefined ? [] : [commandRow(command, '', phone)];
    })
    .slice(0, RECENT_COMMANDS_SHOWN);
  if (used.length > 0) {
    groups.push({
      key: 'recentCommands',
      labelKey: 'search.recentCommands',
      rows: used,
      emptyKey: null,
    });
  }
  return groups;
}

/**
 * The box's groups for `text`: `hits` from TaskSearch, `lists`, `tags`, `saved` presets and `commands` matched here,
 * and `recent` (newest first) when it's empty. `task` looks up what a row shows of a task.
 */
export function searchView(
  text: string,
  hits: readonly TaskHit[],
  lists: readonly ListName[],
  tags: readonly TagName[],
  saved: readonly SavedName[],
  commands: readonly LabelledCommand[],
  recent: { taskIds: readonly Id[]; commandIds: readonly string[] },
  phone: boolean,
  task: (id: Id) => SearchTaskInfo | null,
): SearchView {
  const groups =
    words(text).length === 0
      ? recentGroups(recent, commands, phone, task)
      : typedGroups(text, hits, lists, tags, saved, commands, phone, task);
  return { groups, rows: groups.flatMap((group) => group.rows) };
}

const PRESET_IDS = { list: listPresetId, tag: tagPresetId, saved: savedPresetId };

/** The lists, tags or saved presets whose titles match, best first. */
function namedRows<Kind extends NamedKind>(
  kind: Kind,
  text: string,
  records: readonly (SavedName & { color?: string })[],
): NamedRow<Kind>[] {
  const byId = new Map(records.map((record) => [record.id, record]));
  return matchCommands(
    text,
    records.map(({ id, title }) => ({ id, label: title })),
  ).flatMap(({ id }) => {
    const record = byId.get(id);
    if (record === undefined) return [];
    return [
      {
        kind,
        key: `${kind}:${id}`,
        presetId: PRESET_IDS[kind](id),
        title: record.title,
        titleRanges: matchedRanges(record.title, text),
        icon: record.icon,
        color: record.color ?? null,
      },
    ];
  });
}

function typedGroups(
  text: string,
  hits: readonly TaskHit[],
  lists: readonly ListName[],
  tags: readonly TagName[],
  saved: readonly SavedName[],
  commands: readonly LabelledCommand[],
  phone: boolean,
  task: (id: Id) => SearchTaskInfo | null,
): SearchGroup[] {
  const tasks = hits.flatMap((hit) => {
    const info = task(hit.taskId);
    return info === null ? [] : [taskRow(hit.taskId, info, text, hit.excerpt)];
  });
  const groups: SearchGroup[] = [
    tasks.length === 0
      ? { key: 'tasks', labelKey: 'search.tasks', rows: [], emptyKey: 'search.noTasks' }
      : {
          key: 'tasks',
          labelKey: 'search.tasksCount',
          labelParams: { count: String(tasks.length) },
          rows: tasks,
          emptyKey: null,
        },
  ];

  const matchedLists = namedRows('list', text, lists);
  if (matchedLists.length > 0) {
    groups.push({ key: 'lists', labelKey: 'search.lists', rows: matchedLists, emptyKey: null });
  }
  const matchedTags = namedRows('tag', text, tags);
  if (matchedTags.length > 0) {
    groups.push({ key: 'tags', labelKey: 'search.tags', rows: matchedTags, emptyKey: null });
  }
  const matchedSaved = namedRows('saved', text, saved);
  if (matchedSaved.length > 0) {
    groups.push({ key: 'saved', labelKey: 'search.saved', rows: matchedSaved, emptyKey: null });
  }

  const named = [...matchedLists, ...matchedTags, ...matchedSaved];
  const shown = new Set(named.map((row) => `go:${row.presetId}`));
  const addTask = commands.find((command) => command.id === 'create:task');
  groups.push({
    key: 'commands',
    labelKey: 'search.commands',
    rows: [
      ...matchCommands(text, commands)
        // One shown above needn't be repeated as its Go to command.
        .filter((command) => !shown.has(command.id))
        .map((command) => commandRow(command, text, phone)),
      {
        kind: 'addTask',
        key: 'addTask',
        text: text.trim(),
        shortcut: phone ? null : (addTask?.shortcut ?? null),
      },
    ],
    emptyKey: null,
  });
  return groups;
}
