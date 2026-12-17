import { listRole, visibleTaskIds, type AccessData } from './access/resolver.ts';
import type { Id, Link, Task } from './model.ts';
import { nextUpTaskIds } from './next-up.ts';
import type { PresetId, PresetView } from './settings.ts';
import { userGraph } from './view.ts';

type CreatedTask = Task & { createdAt: string };

const LIST_PREFIX = 'list-';

/** The preset that shows one list. */
export function listPresetId(listId: Id): PresetId {
  return `${LIST_PREFIX}${listId}`;
}

/** The list a preset shows, or null for the built-in presets. */
export function listIdOfPreset(preset: PresetId): Id | null {
  return preset.startsWith(LIST_PREFIX) ? preset.slice(LIST_PREFIX.length) : null;
}

export interface PresetInput {
  access: AccessData;
  tasks: Iterable<CreatedTask>;
  links: Iterable<Link>;
  userId: Id;
  defaultListId: Id;
}

export interface PresetResult {
  tasks: CreatedTask[];
  /** Tasks the preset matches that the show/hide toggles hide. */
  hiddenCount: number;
  /** The tasks the user sees that are next up (see next-up.ts), for marking the rows. */
  nextUp: Set<Id>;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Incomplete first, then by creation time, then by ID. */
function byDisplayOrder(a: CreatedTask, b: CreatedTask): number {
  return (
    Number(a.completedAt !== null) - Number(b.completedAt !== null) ||
    byText(a.createdAt, b.createdAt) ||
    byText(a.id, b.id)
  );
}

/** The tasks a built-in preset matches, before the show/hide toggles. Today and Upcoming have no filter yet. */
function matches(input: PresetInput, preset: Exclude<PresetId, 'today' | 'upcoming'>, task: CreatedTask): boolean {
  const { access, userId } = input;
  switch (preset) {
    case 'inbox':
      return task.listId === input.defaultListId;
    case 'all':
      return true;
    case 'shared':
      return (
        listRole(access, userId, task.listId) === null &&
        access.grants.some((g) => g.userId === userId && g.target.kind === 'task' && g.target.id === task.id)
      );
    default:
      return task.listId === listIdOfPreset(preset);
  }
}

/** The tasks a built-in preset shows the user, in display order, and how many its toggles hide. */
export function presetTasks(
  input: PresetInput,
  preset: Exclude<PresetId, 'today' | 'upcoming'>,
  view: PresetView,
): PresetResult {
  const tasks = [...input.tasks];
  const links = [...input.links];
  const visible = visibleTaskIds(input.access, input.userId);
  const nextUp = nextUpTaskIds(userGraph(input.access, tasks, links, input.userId));
  const matched = tasks.filter((t) => visible.has(t.id) && matches(input, preset, t)).sort(byDisplayOrder);
  const shown = matched.filter((t) => {
    if (!view.showCompleted && t.completedAt !== null) return false;
    const blocked = t.completedAt === null && !nextUp.has(t.id);
    return view.showBlocked || !blocked;
  });
  return { tasks: shown, hiddenCount: matched.length - shown.length, nextUp };
}

/** Whether the tasks come from more than one list. */
export function spansLists(tasks: readonly Task[]): boolean {
  return new Set(tasks.map((t) => t.listId)).size > 1;
}
