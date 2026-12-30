import {
  baseOf,
  defaultViewOf,
  isChanged,
  isSavedPreset,
  listPresetId,
  offersShowLater,
  presetField,
  presetView,
  savedPresetId,
  shownPages,
  tagPresetId,
  type FilterRecords,
  type Id,
  type Page,
  type PresetId,
  type Settings,
} from '@tdl/domain';
import { SETTINGS_CATEGORIES } from '../display/settings-display.ts';
import {
  pageChange,
  presetPath,
  rememberedPath,
  savedPresetsInOrder,
  type ListName,
  type TagName,
} from './navigation.ts';

// The command palette's commands (Keyboard shortcuts spec; the set agreed for plan 1b in the
// plan's design): which apply where the user is, and what each does. Search and the palette are
// one box, so these are matched with the same typo tolerance as tasks (shell/search-display.ts).

/** Where the user is: the page (its address, and preset and page if it's one), and the open task. */
export interface CommandContext {
  route: string;
  presetId: PresetId | null;
  page: Page | null;
  openTaskId: Id | null;
  lists: ListName[];
  tags: TagName[];
  settings: Settings;
  /** Every list and tag on the device: `lists` leaves some out. They say which filters count. */
  records: FilterRecords;
  /** The open task, if known: whether it's done, and whether the user may change and move it. */
  openTask?: { done: boolean; editable: boolean; canMove: boolean };
}

export interface Command {
  id: string;
  labelKey: string;
  labelParams?: Record<string, string>;
  /** Its default shortcut, as the user would type it. */
  shortcut: string | null;
  group: 'go' | 'create' | 'page' | 'task' | 'app';
  /** Opens a "not built yet" placeholder. */
  placeholder: boolean;
}

export type TaskAction =
  | 'complete'
  | 'incomplete'
  | 'moveTo'
  | 'schedule'
  | 'deadline'
  | 'addPrerequisite'
  | 'addPostrequisite'
  | 'copyLink';

/** What running a command does. */
export type CommandRun =
  | { kind: 'navigate'; path: string }
  /** Switches the preset's page, remembering it (see `pageChange`). */
  | { kind: 'page'; path: string; change: { field: string; value: Page } | null }
  | { kind: 'setting'; field: string; value: unknown }
  /** Puts the preset back to its defaults, and its page with it (see `resetPreset`). */
  | { kind: 'reset'; preset: PresetId }
  /** Opens the advanced filter's builder on the page's preset. */
  | { kind: 'advancedFilter' }
  /** Asks for a name, to keep the page's filters and sorts under. */
  | { kind: 'saveAsNew'; preset: PresetId }
  /** Makes a saved preset's changes what is saved. */
  | { kind: 'saveChanges'; preset: PresetId }
  | { kind: 'newFilter' }
  | { kind: 'addTask'; presetId: PresetId | null }
  | { kind: 'newList' }
  | { kind: 'newTag' }
  | { kind: 'task'; action: TaskAction; taskId: Id }
  | { kind: 'search' }
  | { kind: 'theme' }
  | { kind: 'logOut' };

interface Entry extends Command {
  run: CommandRun;
}

const PLACEHOLDER_PAGES: ReadonlySet<Page> = new Set(['calendar', 'tree', 'graph']);
const BUILT_IN = ['inbox', 'today', 'upcoming', 'shared', 'all'] as const;

function entry(
  group: Command['group'],
  id: string,
  labelKey: string,
  run: CommandRun,
  options: { shortcut?: string; placeholder?: boolean; labelParams?: Record<string, string> } = {},
): Entry {
  return {
    id,
    labelKey,
    ...(options.labelParams === undefined ? {} : { labelParams: options.labelParams }),
    shortcut: options.shortcut ?? null,
    group,
    placeholder: options.placeholder ?? false,
    run,
  };
}

const go = (path: string): CommandRun => ({ kind: 'navigate', path });

function goTo(context: CommandContext): Entry[] {
  const { settings } = context;
  const goToNamed = (preset: PresetId, labelKey: string, { title }: { title: string }): Entry =>
    entry('go', `go:${preset}`, labelKey, go(rememberedPath(preset, settings)), {
      labelParams: { name: title },
    });
  const entries = [
    ...BUILT_IN.map((preset) =>
      entry('go', `go:${preset}`, `commands.go.${preset}`, go(rememberedPath(preset, settings))),
    ),
    ...savedPresetsInOrder(settings).map((saved) =>
      goToNamed(savedPresetId(saved.id), 'commands.goToSaved', saved),
    ),
    ...context.lists.map((list) => goToNamed(listPresetId(list.id), 'commands.goToList', list)),
    ...context.tags.map((tag) => goToNamed(tagPresetId(tag.id), 'commands.goToTag', tag)),
    entry('go', 'go:invitations', 'commands.go.invitations', go('/invitations')),
    entry('go', 'go:trash', 'commands.go.trash', go('/trash')),
    entry('go', 'go:settings', 'commands.go.settings', go('/settings')),
    // Administration is for admins, whom the context doesn't know: Settings shows it to them.
    ...SETTINGS_CATEGORIES.filter((category) => category.adminOnly !== true).map((category) =>
      entry(
        'go',
        `go:settings/${category.key}`,
        `commands.settingsCategory.${category.key}`,
        go(`/settings/${category.key}`),
      ),
    ),
    entry('go', 'go:devices', 'commands.go.devices', go('/settings/account')),
  ];
  // Not the page that's open.
  return entries.filter((e) => e.run.kind !== 'navigate' || e.run.path !== context.route);
}

function create(context: CommandContext): Entry[] {
  return [
    entry(
      'create',
      'create:task',
      'commands.addTask',
      { kind: 'addTask', presetId: context.presetId },
      {
        shortcut: 'q',
      },
    ),
    entry('create', 'create:list', 'commands.newList', { kind: 'newList' }),
    entry('create', 'create:tag', 'commands.newTag', { kind: 'newTag' }),
    entry('create', 'create:savedFilter', 'commands.newSavedFilter', { kind: 'newFilter' }),
  ];
}

function currentPage(context: CommandContext): Entry[] {
  const { presetId: preset, page: open, settings, records } = context;
  const base = preset === null ? null : baseOf(settings, preset);
  // No page, or one of a saved preset that isn't there.
  if (preset === null || base === null || open === null) return [];
  const pages = shownPages(settings)
    .filter((page) => page !== open)
    .map((page) =>
      entry(
        'page',
        `page:${page}`,
        `commands.showAs.${page}`,
        {
          kind: 'page',
          path: presetPath(preset, page),
          change: pageChange(settings, preset, page),
        },
        { placeholder: PLACEHOLDER_PAGES.has(page) },
      ),
    );
  const view = presetView(settings, preset);
  const toggle = (
    property: 'showCompleted' | 'showBlocked' | 'showLater',
    name: 'Completed' | 'Blocked' | 'Later',
  ): Entry => {
    const shown = view[property];
    const id = `page:${shown ? 'hide' : 'show'}${name}`;
    return entry('page', id, `commands.${shown ? 'hide' : 'show'}${name}`, {
      kind: 'setting',
      field: presetField(preset, property),
      value: !shown,
    });
  };
  const toggles = [toggle('showCompleted', 'Completed')];
  // Next up is a quick filter, which the advanced filter takes over from.
  if (view.filterAdvanced === null) toggles.push(toggle('showBlocked', 'Blocked'));
  // Today and Upcoming have nothing to defer.
  if (offersShowLater(base)) toggles.push(toggle('showLater', 'Later'));
  const advanced = entry('page', 'page:advancedFilter', 'commands.advancedFilter', {
    kind: 'advancedFilter',
  });
  // It stands at the page's own row, which an open task covers.
  const filters = context.openTaskId === null ? [advanced] : [];
  const reset = entry('page', 'page:reset', 'commands.resetPage', { kind: 'reset', preset });
  const changed = isChanged(base, view, defaultViewOf(settings, preset), records);
  const saveAsNew = entry('page', 'page:saveAsNew', 'commands.saveAsNew', {
    kind: 'saveAsNew',
    preset,
  });
  const saveChanges = entry('page', 'page:saveChanges', 'commands.saveChanges', {
    kind: 'saveChanges',
    preset,
  });
  const saves = changed && isSavedPreset(preset) ? [saveChanges, saveAsNew] : [saveAsNew];
  return [...pages, ...toggles, ...filters, ...saves, ...(changed ? [reset] : [])];
}

function openTask(context: CommandContext): Entry[] {
  const taskId = context.openTaskId;
  if (taskId === null) return [];
  const task = context.openTask ?? { done: false, editable: true, canMove: true };
  const action = (name: TaskAction): Entry =>
    entry('task', `task:${name}`, `commands.task.${name}`, { kind: 'task', action: name, taskId });
  const changes: TaskAction[] = [task.done ? 'incomplete' : 'complete'];
  if (task.canMove) changes.push('moveTo');
  changes.push('schedule', 'deadline');
  changes.push('addPrerequisite', 'addPostrequisite');
  return [...(task.editable ? changes.map(action) : []), action('copyLink')];
}

function app(): Entry[] {
  return [
    entry('app', 'app:search', 'commands.searchTasks', { kind: 'search' }, { shortcut: '/' }),
    entry('app', 'app:theme', 'commands.switchTheme', { kind: 'theme' }),
    entry('app', 'app:logOut', 'commands.logOut', { kind: 'logOut' }),
  ];
}

function entries(context: CommandContext): Entry[] {
  return [
    ...goTo(context),
    ...create(context),
    ...currentPage(context),
    ...openTask(context),
    ...app(),
  ];
}

/** The commands that apply in `context`: none that don't (Keyboard shortcuts spec). */
export function commandsFor(context: CommandContext): Command[] {
  return entries(context).map(({ run, ...command }) => {
    void run;
    return command;
  });
}

/** What running the command `id` does in `context`, or null if it doesn't apply there. */
export function commandRun(id: string, context: CommandContext): CommandRun | null {
  return entries(context).find((e) => e.id === id)?.run ?? null;
}
