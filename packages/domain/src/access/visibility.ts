import type { Id, Link } from '../model.ts';
import { canSeeTag, listRole, visibleTaskIds, type AccessData } from './resolver.ts';

type LinkEnds = Pick<Link, 'id' | 'prerequisiteId' | 'postrequisiteId'>;

const SET_OF = { list: 'lists', task: 'tasks', link: 'links', grant: 'grants', subtask: 'subtasks', tag: 'tags', tagging: 'taggings' } as const;

export interface VisibleRecords {
  lists: Set<Id>;
  tasks: Set<Id>;
  links: Set<Id>;
  grants: Set<Id>;
  subtasks: Set<Id>;
  tags: Set<Id>;
  taggings: Set<Id>;
}

/**
 * Every record the user may see: lists they have a role on, visible tasks, links between visible
 * tasks, the subtasks of visible tasks, relevant grants, the tags they can see, and the taggings of
 * those tags on visible tasks.
 */
export function visibleRecords(data: AccessData, links: Iterable<LinkEnds>, userId: Id): VisibleRecords {
  const lists = new Set<Id>();
  for (const id of data.lists.keys()) {
    if (listRole(data, userId, id) !== null) lists.add(id);
  }
  const tasks = visibleTaskIds(data, userId);
  const visibleLinks = new Set<Id>();
  for (const link of links) {
    if (tasks.has(link.prerequisiteId) && tasks.has(link.postrequisiteId)) visibleLinks.add(link.id);
  }
  const grants = new Set<Id>();
  for (const grant of data.grants) {
    const listId = grant.target.kind === 'list' ? grant.target.id : data.tasks.get(grant.target.id)?.listId;
    const ownsTarget = listId !== undefined && data.lists.get(listId)?.ownerId === userId;
    if (grant.userId === userId || ownsTarget) grants.add(grant.id);
  }
  const subtasks = new Set<Id>();
  for (const [id, subtask] of data.subtasks ?? []) {
    if (tasks.has(subtask.taskId)) subtasks.add(id);
  }
  const tags = new Set<Id>();
  for (const id of data.tags?.keys() ?? []) {
    if (canSeeTag(data, userId, id)) tags.add(id);
  }
  const taggings = new Set<Id>();
  for (const [id, tagging] of data.taggings ?? []) {
    if (tasks.has(tagging.taskId) && tags.has(tagging.tagId)) taggings.add(id);
  }
  return { lists, tasks, links: visibleLinks, grants, subtasks, tags, taggings };
}

/** The users for whom `visibleRecords` contains the record. Candidates are the owners of lists and tags, and the grantees, in `data`. */
export function audienceOf(
  data: AccessData,
  links: Iterable<LinkEnds>,
  record: RecordKey,
): Set<Id> {
  const candidates = new Set<Id>();
  for (const list of data.lists.values()) candidates.add(list.ownerId);
  for (const grant of data.grants) candidates.add(grant.userId);
  for (const tag of data.tags?.values() ?? []) candidates.add(tag.ownerId);
  const linkList = [...links];
  const audience = new Set<Id>();
  for (const userId of candidates) {
    if (visibleRecords(data, linkList, userId)[SET_OF[record.type]].has(record.id)) audience.add(userId);
  }
  return audience;
}

/** A record by type and ID. */
export interface RecordKey {
  type: 'list' | 'task' | 'link' | 'grant' | 'subtask' | 'tag' | 'tagging';
  id: Id;
}

// Forget order: what refers to a record goes before it.
const FORGET_ORDER = ['grant', 'link', 'subtask', 'tagging', 'task', 'tag', 'list'] as const;

/**
 * What the user gains and loses between two states. `lost` is in forget order: grants, links,
 * subtasks, taggings, tasks, tags, lists, each by ID. `gained` is unordered (its history is merged by sequence number).
 */
export function visibilityChange(before: AccessData, after: AccessData, links: Iterable<LinkEnds>, userId: Id): { gained: RecordKey[]; lost: RecordKey[] } {
  const linkList = [...links];
  const was = visibleRecords(before, linkList, userId);
  const is = visibleRecords(after, linkList, userId);
  const difference = (a: VisibleRecords, b: VisibleRecords): RecordKey[] =>
    FORGET_ORDER.flatMap((type) => [...a[SET_OF[type]]].filter((id) => !b[SET_OF[type]].has(id)).sort().map((id) => ({ type, id })));
  return { gained: difference(is, was), lost: difference(was, is) };
}

// A list's trash marks (its `trash` and `restore`) reach everyone who sees one of its tasks, so a
// task granted on its own is in its grantee's Trash with its list (Delete a task: "A trashed task
// is in the Trash for everyone who can see it"). The grantee gets nothing else of the list.

/** The lists whose trash marks the user holds without seeing the list: those of the tasks they see through a task grant alone. */
export function trashMarkLists(data: AccessData, userId: Id): Set<Id> {
  const visible = visibleRecords(data, [], userId);
  const lists = new Set<Id>();
  for (const taskId of visible.tasks) {
    const listId = data.tasks.get(taskId)?.listId;
    if (listId !== undefined && !visible.lists.has(listId)) lists.add(listId);
  }
  return lists;
}

/** Who gets a list's `trash` and `restore`: everyone who sees the list or one of its tasks. Candidates are the owners and grantees in `data`. */
export function trashMarkAudienceOf(data: AccessData, listId: Id): Set<Id> {
  const candidates = new Set<Id>();
  for (const list of data.lists.values()) candidates.add(list.ownerId);
  for (const grant of data.grants) candidates.add(grant.userId);
  const audience = new Set<Id>();
  for (const userId of candidates) {
    if (visibleRecords(data, [], userId).lists.has(listId) || trashMarkLists(data, userId).has(listId)) audience.add(userId);
  }
  return audience;
}

/**
 * The lists whose trash marks alone the user gains and loses between two states, by ID, sorted.
 * Gained: marks they now hold without seeing the list, including a list they stopped seeing (its
 * `forget` drops its marks, so they're sent again after it). Lost: marks they held, of a list they
 * neither see nor hold marks for now. A list they start seeing comes with its whole history instead.
 */
export function trashMarkChange(before: AccessData, after: AccessData, userId: Id): { gained: Id[]; lost: Id[] } {
  const was = trashMarkLists(before, userId);
  const is = trashMarkLists(after, userId);
  const seen = visibleRecords(after, [], userId).lists;
  return {
    gained: [...is].filter((id) => !was.has(id)).sort(),
    lost: [...was].filter((id) => !is.has(id) && !seen.has(id)).sort(),
  };
}
