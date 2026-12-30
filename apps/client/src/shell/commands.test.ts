import {
  DEFAULT_PRESET_VIEW,
  DEFAULT_SETTINGS,
  defaultPresetView,
  type BasePreset,
  type PresetId,
  type PresetView,
  type Settings,
} from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import { commandRun, commandsFor, type Command, type CommandContext } from './commands.ts';

const INBOX = '0190a1b2-c3d4-7e5f-8a6b-000000000000';
const HOUSE = '0190a1b2-c3d4-7e5f-8a6b-000000000001';
const PHONE = '0190a1b2-c3d4-7e5f-8a6b-000000000002';
const TASK = '0190a1b2-c3d4-7e5f-8a6b-0000000000aa';

const house = { id: HOUSE, title: 'House', icon: 'house-icon', color: '#26a69a' };
const phone = { id: PHONE, title: 'Phone', icon: 'phone-icon', color: '#ab47bc' };

const base: CommandContext = {
  route: '/presets/inbox/list',
  presetId: 'inbox',
  page: 'list',
  openTaskId: null,
  lists: [house],
  tags: [phone],
  settings: DEFAULT_SETTINGS,
  records: { lists: new Map([[INBOX, {}]]), tags: new Map() },
};

/** `settings` with one preset changed. */
const withView = (preset: BasePreset, view: Partial<PresetView>): Settings => ({
  ...DEFAULT_SETTINGS,
  presets: { [preset]: { ...defaultPresetView(preset), ...view } },
});

const ids = (commands: Command[]): string[] => commands.map((command) => command.id);
const byId = (commands: Command[], id: string): Command | undefined =>
  commands.find((command) => command.id === id);

/** A translation key's text, as en-US.json has it. */
function text(key: string): string {
  let node: unknown = enUS;
  for (const part of key.split('.')) node = (node as Record<string, unknown>)[part];
  if (typeof node !== 'string') throw new Error(`no translation for ${key}`);
  return node;
}

describe('commandsFor', () => {
  test('the agreed set, outside task detail', () => {
    expect(ids(commandsFor(base))).toEqual([
      // Go to: each preset, list and tag, Settings and each category, Invitations, Devices.
      'go:today',
      'go:upcoming',
      'go:shared',
      'go:all',
      `go:list-${HOUSE}`,
      `go:tag-${PHONE}`,
      'go:invitations',
      'go:trash',
      'go:settings',
      'go:settings/account',
      'go:settings/language',
      'go:settings/appearance',
      'go:settings/navigation',
      'go:settings/notifications',
      'go:settings/tasks',
      'go:settings/shortcuts',
      'go:settings/integrations',
      'go:settings/importExport',
      'go:settings/server',
      'go:devices',
      // Create.
      'create:task',
      'create:list',
      'create:tag',
      'create:savedFilter',
      // The current page.
      'page:calendar',
      'page:tree',
      'page:graph',
      'page:showCompleted',
      // Blocked tasks show by default.
      'page:hideBlocked',
      'page:hideLater',
      'page:advancedFilter',
      'page:saveAsNew',
      // App.
      'app:search',
      'app:theme',
      'app:logOut',
    ]);
  });

  test("a Go to command for the page that's open isn't listed", () => {
    expect(ids(commandsFor(base))).not.toContain('go:inbox');
    expect(ids(commandsFor({ ...base, route: '/settings' }))).toContain('go:inbox');
    expect(ids(commandsFor({ ...base, route: '/settings' }))).not.toContain('go:settings');
  });

  test('each tag has one Go to command, naming it, for the page it remembers', () => {
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      presets: { [`tag-${PHONE}`]: { ...DEFAULT_PRESET_VIEW, page: 'tree' } },
    };
    const context = { ...base, settings };
    const matching = commandsFor(context).filter((c) => c.id === `go:tag-${PHONE}`);
    expect(matching.map((c) => c.labelParams)).toEqual([{ name: 'Phone' }]);
    expect(commandRun(`go:tag-${PHONE}`, context)).toEqual({
      kind: 'navigate',
      path: `/presets/tag-${PHONE}/tree`,
    });
  });

  test('New tag opens its field, as New list does', () => {
    expect(commandRun('create:tag', base)).toEqual({ kind: 'newTag' });
    expect(commandRun('create:list', base)).toEqual({ kind: 'newList' });
  });

  test("on a tag's page, a new task is for that page", () => {
    const onTag: CommandContext = {
      ...base,
      route: `/presets/tag-${PHONE}/list`,
      presetId: `tag-${PHONE}`,
    };
    expect(commandRun('create:task', onTag)).toEqual({
      kind: 'addTask',
      presetId: `tag-${PHONE}`,
    });
    expect(ids(commandsFor(onTag))).not.toContain(`go:tag-${PHONE}`);
  });

  test('every label is translated, and a list is named', () => {
    const shown: Settings = {
      ...DEFAULT_SETTINGS,
      presets: {
        inbox: {
          ...defaultPresetView('inbox'),
          page: 'tree',
          showCompleted: true,
          showBlocked: false,
          showLater: true,
        },
      },
    };
    // Between them, these give every command: both sides of each toggle, every page to switch
    // to (List from Tree), Inbox (from elsewhere), and Complete and Mark incomplete.
    const contexts: CommandContext[] = [
      { ...base, openTaskId: TASK },
      { ...base, openTaskId: TASK, openTask: { done: true, editable: true, canMove: true } },
      { ...base, route: '/presets/inbox/tree', page: 'tree', settings: shown },
      { ...base, route: '/settings', presetId: null, page: null },
    ];
    const seen = new Set<string>();
    for (const context of contexts) {
      for (const command of commandsFor(context)) {
        expect(text(command.labelKey)).not.toBe('');
        seen.add(command.id);
      }
    }
    for (const id of [
      'go:inbox',
      'page:list',
      'page:showCompleted',
      'page:hideCompleted',
      'page:showBlocked',
      'page:hideBlocked',
      'page:reset',
      'task:complete',
      'task:incomplete',
    ])
      expect(seen).toContain(id);
    const commands = commandsFor({ ...base, openTaskId: TASK });
    expect(byId(commands, `go:list-${HOUSE}`)?.labelParams).toEqual({ name: 'House' });
  });

  test('placeholder commands are marked and open their placeholder', () => {
    const commands = commandsFor(base);
    const placeholders = commands.filter((command) => command.placeholder).map((c) => c.id);
    expect(placeholders).toEqual(['page:calendar', 'page:tree', 'page:graph']);
    expect(commandRun('go:today', base)).toEqual({ kind: 'navigate', path: '/presets/today/list' });
    expect(commandRun('go:trash', base)).toEqual({ kind: 'navigate', path: '/trash' });
    expect(commandRun('create:savedFilter', base)).toEqual({ kind: 'newFilter' });
    expect(commandRun('page:tree', base)).toEqual({
      kind: 'page',
      path: '/presets/inbox/tree',
      change: { field: 'preset.inbox.page', value: 'tree' },
    });
  });

  test('shortcuts: Add task is q and Search tasks is /', () => {
    const commands = commandsFor(base);
    expect(byId(commands, 'create:task')?.shortcut).toBe('q');
    expect(byId(commands, 'app:search')?.shortcut).toBe('/');
    expect(text(byId(commands, 'app:search')?.labelKey ?? '')).toBe('Search tasks');
    expect(byId(commands, 'go:settings')?.shortcut).toBeNull();
  });

  test('page commands only on a preset, and show or hide as the page has it', () => {
    expect(
      ids(commandsFor({ ...base, route: '/settings', presetId: null, page: null })),
    ).not.toContain('page:tree');
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      presets: {
        inbox: {
          ...defaultPresetView('inbox'),
          page: 'list',
          showCompleted: true,
          showBlocked: false,
          showLater: true,
        },
      },
    };
    const commands = ids(commandsFor({ ...base, settings }));
    expect(commands).toContain('page:hideCompleted');
    expect(commands).toContain('page:showBlocked');
    expect(commandRun('page:hideCompleted', { ...base, settings })).toEqual({
      kind: 'setting',
      field: 'preset.inbox.showCompleted',
      value: false,
    });
  });

  test('the toggles include Tasks scheduled later, except on Today and Upcoming', () => {
    const on = (presetId: 'inbox' | 'today' | 'upcoming'): string[] =>
      ids(commandsFor({ ...base, route: `/presets/${presetId}/list`, presetId })).filter((id) =>
        id.endsWith('Later'),
      );
    expect(on('inbox')).toEqual(['page:hideLater']);
    expect(on('today')).toEqual([]);
    expect(on('upcoming')).toEqual([]);
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      presets: { inbox: { ...DEFAULT_PRESET_VIEW, showLater: false } },
    };
    expect(commandRun('page:showLater', { ...base, settings })).toEqual({
      kind: 'setting',
      field: 'preset.inbox.showLater',
      value: true,
    });
  });

  test("the commands for blocked tasks are named as the Next up filter's two sides", () => {
    const label = (settings: Settings, id: string): string =>
      text(byId(commandsFor({ ...base, settings }), id)?.labelKey ?? '');
    expect(label(DEFAULT_SETTINGS, 'page:hideBlocked')).toBe('Show only next-up tasks');
    expect(label(withView('inbox', { showBlocked: false }), 'page:showBlocked')).toBe(
      'Show blocked tasks too',
    );
  });

  test('while the advanced filter is on, the commands for blocked tasks are not offered', () => {
    const settings = withView('inbox', { filterAdvanced: { match: 'all', items: [] } });
    const offered = ids(commandsFor({ ...base, settings }));
    expect(offered).not.toContain('page:hideBlocked');
    expect(offered).not.toContain('page:showBlocked');
    expect(offered).toContain('page:advancedFilter');
  });

  test('Advanced filter… opens its builder, not under an open task', () => {
    const command = byId(commandsFor(base), 'page:advancedFilter');
    expect(text(command?.labelKey ?? '')).toBe('Advanced filter…');
    expect(commandRun('page:advancedFilter', base)).toEqual({ kind: 'advancedFilter' });
    expect(commandRun('page:advancedFilter', { ...base, openTaskId: TASK })).toBeNull();
  });

  test('Reset this page is offered only while the preset showing is changed', () => {
    expect(ids(commandsFor(base))).not.toContain('page:reset');
    expect(commandRun('page:reset', base)).toBeNull();
    // Another preset's change doesn't count.
    const other = { ...base, settings: withView('all', { showCompleted: true }) };
    expect(ids(commandsFor(other))).not.toContain('page:reset');

    const settings = withView('inbox', { showCompleted: true, filterDeadline: 'today' });
    const changed = { ...base, settings };
    const command = byId(commandsFor(changed), 'page:reset');
    expect(text(command?.labelKey ?? '')).toBe('Reset this page');
    // What to change is worked out when it's stored (resetPreset).
    expect(commandRun('page:reset', changed)).toEqual({ kind: 'reset', preset: 'inbox' });
  });

  test('a filter for the default list counts as a change, though the lists named leave it out', () => {
    const settings = withView('all', { filterLists: [INBOX] });
    const onAll: CommandContext = {
      ...base,
      route: '/presets/all/list',
      presetId: 'all',
      settings,
    };
    expect(ids(commandsFor(onAll))).toContain('page:reset');
    // One for a list that's gone doesn't.
    const gone = { ...onAll, settings: withView('all', { filterLists: ['gone'] }) };
    expect(ids(commandsFor(gone))).not.toContain('page:reset');
  });

  test("hidden pages aren't offered", () => {
    const settings: Settings = { ...DEFAULT_SETTINGS, pagesShown: ['list', 'tree'] };
    const pages = ids(commandsFor({ ...base, settings })).filter((id) => id.startsWith('page:'));
    expect(pages).toEqual([
      'page:tree',
      'page:showCompleted',
      'page:hideBlocked',
      'page:hideLater',
      'page:advancedFilter',
      'page:saveAsNew',
    ]);
  });

  test('task commands only with a task open', () => {
    const open = ids(commandsFor({ ...base, openTaskId: TASK }));
    expect(open.filter((id) => id.startsWith('task:'))).toEqual([
      'task:complete',
      'task:moveTo',
      'task:schedule',
      'task:deadline',
      'task:addPrerequisite',
      'task:addPostrequisite',
      'task:copyLink',
    ]);
    expect(ids(commandsFor(base)).filter((id) => id.startsWith('task:'))).toEqual([]);
  });

  test('a done task offers Mark incomplete; one the user may not change, only Copy link', () => {
    const done = {
      ...base,
      openTaskId: TASK,
      openTask: { done: true, editable: true, canMove: false },
    };
    expect(ids(commandsFor(done)).filter((id) => id.startsWith('task:'))).toEqual([
      'task:incomplete',
      'task:schedule',
      'task:deadline',
      'task:addPrerequisite',
      'task:addPostrequisite',
      'task:copyLink',
    ]);
    const viewer = {
      ...base,
      openTaskId: TASK,
      openTask: { done: false, editable: false, canMove: false },
    };
    expect(ids(commandsFor(viewer)).filter((id) => id.startsWith('task:'))).toEqual([
      'task:copyLink',
    ]);
    expect(commandRun('task:complete', { ...base, openTaskId: TASK })).toEqual({
      kind: 'task',
      action: 'complete',
      taskId: TASK,
    });
  });

  test('what the others do', () => {
    expect(commandRun(`go:list-${HOUSE}`, base)).toEqual({
      kind: 'navigate',
      path: `/presets/list-${HOUSE}/list`,
    });
    expect(commandRun('go:settings/appearance', base)).toEqual({
      kind: 'navigate',
      path: '/settings/appearance',
    });
    expect(commandRun('go:devices', base)).toEqual({ kind: 'navigate', path: '/settings/account' });
    expect(commandRun('go:invitations', base)).toEqual({ kind: 'navigate', path: '/invitations' });
    expect(commandRun('create:list', base)).toEqual({ kind: 'newList' });
    expect(commandRun('app:search', base)).toEqual({ kind: 'search' });
    expect(commandRun('app:theme', base)).toEqual({ kind: 'theme' });
    expect(commandRun('app:logOut', base)).toEqual({ kind: 'logOut' });
  });

  test('Add task is for the preset showing, or none on any other page', () => {
    const onHouse = {
      ...base,
      route: `/presets/list-${HOUSE}/list`,
      presetId: `list-${HOUSE}` as const,
    };
    expect(commandRun('create:task', onHouse)).toEqual({
      kind: 'addTask',
      presetId: `list-${HOUSE}`,
    });
    const elsewhere = { ...base, route: '/settings', presetId: null, page: null };
    expect(commandRun('create:task', elsewhere)).toEqual({ kind: 'addTask', presetId: null });
  });

  test('Schedule and Set deadline open their pickers on the open task', () => {
    const open = { ...base, openTaskId: TASK };
    expect(commandRun('task:schedule', open)).toEqual({
      kind: 'task',
      action: 'schedule',
      taskId: TASK,
    });
    expect(commandRun('task:deadline', open)).toEqual({
      kind: 'task',
      action: 'deadline',
      taskId: TASK,
    });
  });

  test("a command that isn't listed in the context does nothing", () => {
    expect(commandRun('task:complete', base)).toBeNull();
    expect(commandRun('go:inbox', base)).toBeNull();
    expect(commandRun('nonsense', base)).toBeNull();
  });
});

describe("a saved preset's page", () => {
  const saved: PresetId = `saved-${HOUSE}`;
  const on = (preset: BasePreset, view: Partial<PresetView> = {}): string[] => {
    const own = { ...defaultPresetView(preset), filterDeadline: 'today' as const };
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      saved: new Map([[HOUSE, { id: HOUSE, title: 'Mine', base: preset, view: own }]]),
      presets: { [saved]: { ...own, ...view } },
    };
    return ids(commandsFor({ ...base, presetId: saved, settings })).filter((id) =>
      id.startsWith('page:'),
    );
  };

  test('is offered to go to, by its name as a saved filter', () => {
    const own = defaultPresetView('all');
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      saved: new Map([[HOUSE, { id: HOUSE, title: 'Mine', base: 'all', view: own }]]),
    };
    const command = byId(commandsFor({ ...base, settings }), `go:${saved}`);
    expect(command).toMatchObject({
      labelKey: 'commands.goToSaved',
      labelParams: { name: 'Mine' },
    });
    expect(commandRun(`go:${saved}`, { ...base, settings })).toEqual({
      kind: 'navigate',
      path: `/presets/${saved}/list`,
    });
  });

  test('offers Reset once it differs from what was saved', () => {
    expect(on('all')).not.toContain('page:reset');
    expect(on('all', { filterDeadline: null })).toContain('page:reset');
  });

  test('offers to save its changes, once there are some, and always to save it as a new one', () => {
    expect(on('all')).not.toContain('page:saveChanges');
    expect(on('all')).toContain('page:saveAsNew');
    expect(on('all', { filterDeadline: null })).toContain('page:saveChanges');
    expect(on('all', { filterDeadline: null })).toContain('page:saveAsNew');
    // A preset that isn't a saved one has nothing to save them to.
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      presets: { all: { ...defaultPresetView('all'), filterDeadline: 'today' } },
    };
    const page = { ...base, presetId: 'all' as const, settings };
    expect(commandRun('page:saveChanges', page)).toBeNull();
    expect(commandRun('page:saveAsNew', page)).toEqual({ kind: 'saveAsNew', preset: 'all' });
  });

  test('offers "scheduled later" as what it was made from does', () => {
    expect(on('all')).toContain('page:hideLater');
    expect(on('today')).not.toContain('page:hideLater');
  });

  test("offers nothing for one that isn't there", () => {
    const commands = commandsFor({ ...base, presetId: saved });
    expect(ids(commands).filter((id) => id.startsWith('page:'))).toEqual([]);
  });
});
