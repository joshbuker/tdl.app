import type { Graph } from './graph/graph.ts';
import type { Id, Tag, Tagging } from './model.ts';
import { nextUpTaskIds } from './next-up.ts';
import { TAG_PREFIX } from './preset-prefixes.ts';
import type { BasePreset } from './settings.ts';

/** The icon of a tag that has none chosen: one of LIST_ICONS, which tags share with lists. */
export const DEFAULT_TAG_ICON = 'tag';

/** What two titles that are the same have in common; also for searching in titles. */
export const titleKey = (title: string): string => title.normalize('NFC').toLowerCase().normalize('NFC');

/** Whether two tag titles are the same: ignoring case, and however their letters were composed. */
export function sameTitle(a: string, b: string): boolean {
  return titleKey(a) === titleKey(b);
}

/** The preset that shows one tag's tasks. */
export function tagPresetId(tagId: Id): BasePreset {
  return `${TAG_PREFIX}${tagId}`;
}

/** The tag a preset shows, or null for any other preset. */
export function tagIdOfPreset(preset: BasePreset): Id | null {
  return preset.startsWith(TAG_PREFIX) ? preset.slice(TAG_PREFIX.length) : null;
}

/** The tasks tagged with any tag that has the same title as `tagId`'s; none if there is no such tag. */
export function taskIdsWithTagTitle(tagId: Id, tags: ReadonlyMap<Id, Pick<Tag, 'title'>>, taggings: Iterable<Tagging>): Set<Id> {
  const result = new Set<Id>();
  const title = tags.get(tagId)?.title;
  if (title === undefined) return result;
  const key = titleKey(title);
  const same = new Set([...tags].filter(([, tag]) => titleKey(tag.title) === key).map(([id]) => id));
  for (const tagging of taggings) if (same.has(tagging.tagId)) result.add(tagging.taskId);
  return result;
}

/** How many next-up tasks each tag's page has (the count beside each tag); tags with none are absent. */
export function nextUpCountByTag(g: Graph, tags: ReadonlyMap<Id, Pick<Tag, 'title'>>, taggings: Iterable<Tagging>): Map<Id, number> {
  const nextUp = nextUpTaskIds(g);
  const keys = new Map([...tags].map(([id, tag]) => [id, titleKey(tag.title)]));
  const byTitle = new Map<string, Set<Id>>();
  for (const { taskId, tagId } of taggings) {
    const key = keys.get(tagId);
    if (key === undefined || !nextUp.has(taskId)) continue;
    byTitle.set(key, (byTitle.get(key) ?? new Set()).add(taskId));
  }
  const counts = new Map<Id, number>();
  for (const [id, key] of keys) {
    const tasks = byTitle.get(key);
    if (tasks !== undefined) counts.set(id, tasks.size);
  }
  return counts;
}
