import {
  parseDateValue,
  parseDuration,
  type Id,
  type Named,
  type TitlePart,
  type TitlePartKind,
} from '@tdl/domain';
import { scheduleText, type DateTextOptions, type Text } from './date-text.ts';
import { datedRepeatText } from './recurrence-text.ts';

// How the details recognized in a title show (Natural-language entry spec): highlighted in the
// text, and as chips with a ✕. All words are i18n keys, or text that needs no translation.

/** The keys these texts use (checked by keys.test.ts). */
export const TITLE_PART_KEYS = [
  'create.chipSet',
  'create.deadline',
  'task.prioritize',
  'titleParts.chooseName',
  'titleParts.inTrash',
  'titleParts.keep',
  'titleParts.moveTo',
  'titleParts.moveToNew',
  'titleParts.onSaving',
] as const;

/** The text cut into plain and highlighted runs; together they are the whole text. */
export function titleRuns(
  text: string,
  parts: readonly TitlePart[],
): { text: string; part: TitlePart | null }[] {
  const runs: { text: string; part: TitlePart | null }[] = [];
  let from = 0;
  for (const part of parts) {
    runs.push({ text: text.slice(from, part.start), part: null });
    runs.push({ text: text.slice(part.start, part.end), part });
    from = part.end;
  }
  runs.push({ text: text.slice(from), part: null });
  return runs.filter((run) => run.text !== '');
}

/**
 * What a part's chip says: "Tomorrow 15:00", "Friday · Every Fri", "Deadline Friday", or
 * the title of the list or tag. `text` is the whole title typed.
 */
export function partLabel(
  text: string,
  part: TitlePart,
  names: { lists: readonly Named[]; tags: readonly Named[] },
  o: DateTextOptions,
): Text {
  switch (part.kind) {
    case 'schedule': {
      const { date } = part;
      return date.kind === 'recurrence'
        ? datedRepeatText(dateLabel(date.schedule, null, o), date.rule, o)
        : dateLabel(date.value, date.duration, o);
    }
    case 'deadline':
      return namedDate('create.deadline', part.value, o);
    case 'prioritize':
      return namedDate('task.prioritize', part.value, o);
    case 'list':
    case 'tag': {
      const { name } = part;
      if ('create' in name) return { text: name.create };
      const named = (part.kind === 'list' ? names.lists : names.tags).find(
        ({ id }) => id === name.id,
      );
      // One deleted since it was picked keeps the title typed.
      return { text: named?.title ?? text.slice(part.start + 1, part.end) };
    }
  }
}

/**
 * What saving an edited title will do for a part: as `partLabel`, but a list is where the task moves
 * to, unless it's in that one (`ownList`) already.
 */
export function savingLabel(
  text: string,
  part: TitlePart,
  names: { lists: readonly Named[]; tags: readonly Named[] },
  ownList: Id | null,
  o: DateTextOptions,
): Text {
  const label = partLabel(text, part, names, o);
  if (part.kind !== 'list' || ('id' in part.name && part.name.id === ownList)) return label;
  const key = 'create' in part.name ? 'titleParts.moveToNew' : 'titleParts.moveTo';
  return { key, params: { list: label } };
}

const PART_ICONS: Record<TitlePartKind, string> = {
  schedule: 'event',
  deadline: 'flag',
  prioritize: 'notification_important',
  list: 'arrow_forward',
  tag: 'label',
};

/** The icon of a kind of part, as the chips of the create dialog have them. */
export const partIcon = (kind: TitlePartKind): string => PART_ICONS[kind];

/** The label of the ✕ on a part's chip, which leaves its words in the title. */
export function keepLabel(text: string, part: TitlePart): Text {
  return { key: 'titleParts.keep', params: { text: text.slice(part.start, part.end) } };
}

function dateLabel(value: string, duration: string | null, o: DateTextOptions): Text {
  const length = duration === null ? null : parseDuration(duration);
  return scheduleText(parseDateValue(value), length, o) ?? { text: value };
}

/** As the chip of a date set with a picker: the field, then the date. */
function namedDate(nameKey: string, value: string, o: DateTextOptions): Text {
  return {
    key: 'create.chipSet',
    params: { name: { key: nameKey }, when: dateLabel(value, null, o) },
  };
}
