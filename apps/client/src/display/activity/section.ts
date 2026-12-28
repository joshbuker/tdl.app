import type { DeviceInfo, Id, Person } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { timeText, type DateTextOptions, type Text } from '../date-text.ts';
import { deviceDescription } from '../settings-display.ts';
import { HISTORY_PEOPLE_KEYS, peopleLabel } from '../sharing-display.ts';
import type { ActivityEntry } from './entries.ts';
import { keptText, type ActivityContext, type ActivityLine, type TagsText } from './lines.ts';

// What the Activity section shows around each entry's own words: who made it and on which device,
// what was kept, its flag and its time.

type PersonOf = (id: Id) => Person | null;

/** What the entries' words need from the replica: the titles the user can see, in the Trash too. */
export function activityContext(
  { lists, tasks, tags, deletedTagTitles, trash }: DeviceState,
  userId: Id,
  options: DateTextOptions,
): ActivityContext {
  return {
    ...options,
    userId,
    listTitle: (id) => (lists.get(id) ?? trash.lists.get(id))?.title ?? null,
    taskTitle: (id) => (tasks.get(id) ?? trash.tasks.get(id))?.title ?? null,
    tagTitle: (id) => {
      const title = tags.get(id)?.title ?? deletedTagTitles.get(id);
      // Without a title until the operation that sets it arrives.
      return title === undefined || title === '' ? null : title;
    },
  };
}

/** The other people the entries name, whose names the app must ask for. */
export function peopleNamed(entries: readonly ActivityEntry[]): Id[] {
  const ids = new Set<Id>();
  for (const { authorId, mine, kept } of entries) {
    if (!mine) ids.add(authorId);
    if (kept !== null && !kept.mine) ids.add(kept.authorId);
  }
  return [...ids].sort();
}

/**
 * How many of the entries (newest first) show: the newest `page`, and all down to the oldest one
 * `shown` before, so newer ones that arrive don't push any out.
 */
export function countShown(
  entries: readonly ActivityEntry[],
  shown: ReadonlySet<Id>,
  page: number,
): number {
  const oldest = entries.findLastIndex(({ id }) => shown.has(id));
  return Math.min(entries.length, Math.max(page, oldest + 1));
}

const who = (authorId: Id, mine: boolean, person: PersonOf): Text =>
  peopleLabel(person(authorId), mine, 'short', HISTORY_PEOPLE_KEYS);

/** "You · Firefox on Linux", or just who when the device isn't theirs to see, or isn't known. */
export function madeBy(
  { authorId, mine, deviceId }: ActivityEntry,
  person: PersonOf,
  devices: ReadonlyMap<Id, DeviceInfo>,
): Text {
  const author = who(authorId, mine, person);
  const device = deviceId === null ? undefined : devices.get(deviceId);
  if (device === undefined) return author;
  return { key: 'activity.madeBy', params: { who: author, device: deviceDescription(device) } };
}

/** "bob’s “Stain fence” was kept", for an overridden entry; `render` turns a Text into words. */
export function keptLine(
  { kept }: ActivityEntry,
  person: PersonOf,
  render: (text: Text) => string,
): Text | null {
  return kept === null ? null : keptText(kept, render(who(kept.authorId, kept.mine, person)));
}

/** How an entry's label and values go together ("Renamed it: A → B"); null for a label alone. */
export function lineKey({ from, to }: ActivityLine): (typeof SECTION_KEYS)[number] | null {
  if (from !== undefined && to !== undefined) return 'activity.lineChanged';
  if (to !== undefined) return 'activity.lineSet';
  return from !== undefined ? 'activity.lineCleared' : null;
}

const FLAG_KEYS = {
  overridden: 'activity.overridden',
  completedTwice: 'activity.completedTwice',
  madeTwice: 'activity.madeTwice',
} as const;

export const flagKey = (flag: NonNullable<ActivityEntry['flag']>): string => FLAG_KEYS[flag];

/** Words that stand for a task or list without a title to show, set apart from titles. */
export const isPlaceholder = (text: Text | TagsText): boolean =>
  'key' in text && (text.key === 'activity.deletedTask' || text.key === 'activity.anotherList');

/** "14:12", in the account's time zone and format. */
export function timeOf({ at }: ActivityEntry, o: DateTextOptions): string {
  const instant = Temporal.Instant.fromEpochMilliseconds(at.getTime());
  return timeText(instant.toZonedDateTimeISO(o.timeZone), o);
}

/** The keys these texts use (checked by keys.test.ts). */
export const SECTION_KEYS = [
  'activity.madeBy',
  'activity.lineChanged',
  'activity.lineSet',
  'activity.lineCleared',
  ...Object.values(FLAG_KEYS),
] as const;
