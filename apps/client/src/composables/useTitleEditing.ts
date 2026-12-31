import type { Id, Person } from '@tdl/domain';
import { computed, markRaw, reactive, watch, type ComputedRef, type Reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { hour12Of, type DateTextOptions, type Text } from '../display/date-text.ts';
import { canMoveToNewList, titleLists } from '../display/task-detail-display.ts';
import { savingLabel } from '../display/title-parts.ts';
import { TitleDraft } from '../forms/title-draft.ts';
import { TitleEdit, type SaveTitle } from '../forms/title-edit.ts';
import { canChooseName, TitleBase, titleChange, titleOutcome } from '../forms/title-save.ts';
import { useApp, useDevice, useSettings } from './useApp.ts';
import { useClock } from './useClock.ts';
import { useTitleDetails, type TitleDetails } from './useTitleDetails.ts';

export interface TitleEditing {
  edit: Reactive<TitleEdit<string>>;
  details: TitleDetails;
  save: SaveTitle<string>;
  /** What saving will change, for each part of the title that isn't text. */
  labels: ComputedRef<Text[]>;
}

/**
 * Editing a task's title in task detail, with the details typed in it. It's for that task alone:
 * the dialog may show another by the time it saves. `people`: the owners of shared lists.
 */
export function useTitleEditing(
  taskId: Id,
  title: string,
  people: () => ReadonlyMap<Id, Person>,
): TitleEditing {
  const { state } = useApp();
  const device = useDevice();
  const settings = useSettings();
  const { now, today, timeZone } = useClock();
  const { locale } = useI18n();
  const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));
  const base = reactive(new TitleBase(taskId));
  const task = computed(() => device.value?.tasks.get(taskId) ?? null);
  const lists = computed(() =>
    ready.value === null || device.value === null
      ? []
      : titleLists(device.value, ready.value.me, taskId, people(), base.listIds(edit.dirty)),
  );

  const details = useTitleDetails({
    draft: new TitleDraft(),
    lists: () => lists.value,
    createsLists: () =>
      ready.value !== null &&
      device.value !== null &&
      canMoveToNewList(device.value, ready.value.me, taskId),
    schedule: () => task.value?.schedule ?? null,
    // Read on a linked task too, so that saving says why it can't repeat.
    repeats: () => true,
  });

  // Kept out of the edit's reactive proxy, as what it reads is reactive by itself.
  const typing = markRaw({
    get text() {
      return details.text.value;
    },
    get hasDetails() {
      return details.reading.value.parts.length > 0;
    },
    get isWaiting() {
      return (
        details.reading.value.ambiguous.length > 0 &&
        ready.value !== null &&
        canChooseName(ready.value.replica, taskId)
      );
    },
    outcome: titleOutcome,
    snapshot: details.snapshot,
    reset: details.reset,
  });
  const writer = (): Id | null =>
    ready.value?.replica.writer({ type: 'task', id: taskId }, 'title') ?? null;
  const edit = reactive(new TitleEdit(title, writer, typing));

  // At once, so that nothing arrives between the first letter and noting what it started from.
  watch(
    details.change,
    () => {
      if (ready.value !== null) base.typing(ready.value.replica, edit.dirty);
      edit.changed();
    },
    { flush: 'sync' },
  );

  // The text still has the details in it, so what it was read as is saved instead.
  const save: SaveTitle<string> = async (_text, basedOn) => {
    const current = ready.value;
    const { title: typed, parts, ambiguous } = details.reading.value;
    // Logged out: there is nothing to save it to.
    if (current === null) return { ok: true, value: typed };
    const ctx = { now: now.value, timeZone: timeZone.value };
    return base.save(
      current.undo,
      current.replica,
      titleChange(typed, parts, ambiguous),
      ctx,
      basedOn,
    );
  };

  const labels = computed(() => {
    const options: DateTextOptions = {
      locale: locale.value,
      timeZone: timeZone.value,
      hour12: hour12Of(settings.value.timeFormat),
      today: today.value,
    };
    const names = { lists: lists.value, tags: [...(device.value?.tags.values() ?? [])] };
    const ownList = task.value?.listId ?? null;
    return details.reading.value.parts.map((part) =>
      savingLabel(details.text.value, part, names, ownList, options),
    );
  });

  return { edit, details, save, labels };
}
