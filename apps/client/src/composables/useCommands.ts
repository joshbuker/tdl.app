import type { Id } from '@tdl/domain';
import { useQuasar } from 'quasar';
import { computed, type ComputedRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import type { LabelledCommand } from '../display/search-display.ts';
import { taskDetailView } from '../display/task-detail-display.ts';
import { queueSettings, type SettingChange } from '../forms/setting-changes.ts';
import {
  commandRun,
  commandsFor,
  type CommandContext,
  type CommandRun,
} from '../shell/commands.ts';
import { parsePresetRoute } from '../shell/navigation.ts';
import {
  useApp,
  useDevice,
  useNavigationLists,
  useNavigationTags,
  usePresetNames,
  useSettings,
} from './useApp.ts';
import { useClock } from './useClock.ts';
import { useCreateDialog } from './useCreateDialog.ts';
import { useLogOut } from './useLogOut.ts';
import { useNotices } from './useNotices.ts';
import { useResetPreset } from './useResetPreset.ts';
import { useSaveChanges } from './useSavedFilters.ts';
import {
  advancedFilterRequest,
  newEntryRequest,
  newFilterRequest,
  saveFilterRequest,
  taskDetailRequest,
} from './useShellRequests.ts';

export interface Commands {
  /** The commands that apply where the user is, with their labels translated. */
  commands: ComputedRef<LabelledCommand[]>;
  /** What running `id` does here, or null if it doesn't apply. */
  runOf: (id: string) => CommandRun | null;
  /** Does it (search is already closed), and remembers it as recently used. */
  run: (id: string, effect: CommandRun) => Promise<void>;
}

/**
 * The command palette's commands (shell/commands.ts) for the page showing and the task detail
 * the palette is over (`openTaskId`), and running them.
 */
export function useCommands(openTaskId: ComputedRef<Id | null>): Commands {
  const { state, controller } = useApp();
  const device = useDevice();
  const settings = useSettings();
  const lists = useNavigationLists();
  const tags = useNavigationTags();
  const records = usePresetNames();
  const route = useRoute();
  const router = useRouter();
  const $q = useQuasar();
  const { t } = useI18n();
  const createDialog = useCreateDialog();
  const logOut = useLogOut();
  const resetPreset = useResetPreset();
  const saveChanges = useSaveChanges();
  const notices = useNotices();
  const { now, timeZone } = useClock();

  const context = computed((): CommandContext => {
    const { presetId, page } = route.params;
    const preset =
      typeof presetId === 'string' && typeof page === 'string'
        ? parsePresetRoute(presetId, page)
        : null;
    const taskId = openTaskId.value;
    const view =
      taskId === null || state.value.kind !== 'ready' || device.value === null
        ? null
        : taskDetailView(device.value, state.value.me, taskId, new Map(), {
            timeZone: timeZone.value,
            now: now.value,
            tagOrder: settings.value.tagOrder,
          });
    return {
      route: route.path,
      presetId: preset?.preset ?? null,
      page: preset?.page ?? null,
      openTaskId: view === null ? null : taskId,
      lists: lists.value,
      tags: tags.value,
      settings: settings.value,
      records: records.value,
      ...(view === null
        ? {}
        : {
            openTask: { done: view.done, editable: view.editable, canMove: view.moveTo.length > 0 },
          }),
    };
  });

  const commands = computed(() =>
    commandsFor(context.value).map((command) => ({
      ...command,
      label: t(command.labelKey, command.labelParams ?? {}),
    })),
  );

  function showError(error: string | null): void {
    if (error !== null) notices.error({ key: error });
  }

  /** Saves them, in turn with the page's own changes. */
  async function change(changes: readonly SettingChange[]): Promise<void> {
    showError(await queueSettings(controller, () => changes));
  }

  async function run(id: string, effect: CommandRun): Promise<void> {
    await controller.noteRecentCommand(id).catch((error: unknown) => {
      console.error(error);
    });
    switch (effect.kind) {
      case 'navigate':
        await router.push(effect.path);
        return;
      case 'page':
        await router.push(effect.path);
        if (effect.change !== null) await change([effect.change]);
        return;
      case 'setting':
        await change([{ field: effect.field, value: effect.value }]);
        return;
      case 'reset':
        showError(await resetPreset(effect.preset));
        return;
      case 'advancedFilter':
        advancedFilterRequest.value = { at: Date.now() };
        return;
      case 'saveAsNew':
        saveFilterRequest.value = { preset: effect.preset };
        return;
      case 'saveChanges':
        showError(await saveChanges(effect.preset));
        return;
      case 'newFilter':
        newFilterRequest.value = { at: Date.now() };
        return;
      case 'addTask':
        createDialog.open({ kind: 'plain', presetId: effect.presetId });
        return;
      case 'newList':
      case 'newTag':
        // On phones the field is in Browse.
        if ($q.screen.lt.sm && route.path !== '/browse') await router.push('/browse');
        newEntryRequest.value = {
          kind: effect.kind === 'newList' ? 'list' : 'tag',
          at: Date.now(),
        };
        return;
      case 'task':
        taskDetailRequest.value = { action: effect.action, taskId: effect.taskId };
        return;
      case 'search':
        return;
      case 'theme':
        await change([{ field: 'theme', value: $q.dark.isActive ? 'light' : 'dark' }]);
        return;
      case 'logOut':
        await logOut();
        return;
    }
  }

  return { commands, runOf: (id) => commandRun(id, context.value), run };
}
