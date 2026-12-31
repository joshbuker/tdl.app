import { ApiError, type Held, type NoticeText } from '@tdl/app-core';
import { NetworkError } from '@tdl/sync';
import { errorKey } from '../forms/account-forms.ts';

// What notices say (Undo and Personalization specs). An Undo notice shows while the Undo
// controller holds an action; error notices stay until dismissed. The texts are i18n keys.

/** The Undo notice of each change the user can make, with what it names. */
export const notices = {
  taskCreated: (title: string): NoticeText => ({ key: 'undo.taskCreated', params: { title } }),
  /** Creating a task as a prerequisite or postrequisite of another, in one step. */
  createdLinked: (title: string, side: 'prerequisite' | 'postrequisite'): NoticeText => ({
    key: side === 'prerequisite' ? 'undo.createdPrerequisite' : 'undo.createdPostrequisite',
    params: { title },
  }),
  /** `notice`, saying too that a filter of the page showing hides the task just added. */
  hiddenByFilter: (notice: NoticeText): NoticeText => ({
    ...notice,
    more: 'undo.hiddenByFilter',
  }),
  completed: (title: string): NoticeText => ({ key: 'undo.completed', params: { title } }),
  /** Completing a recurring task's occurrence: `date` is its next one, as text. */
  nextOccurrence: (title: string, date: string): NoticeText => ({
    key: 'undo.nextOccurrence',
    params: { title, date },
  }),
  /** Skipping a recurring task's occurrence. */
  skipped: (title: string, date: string): NoticeText => ({
    key: 'undo.skipped',
    params: { title, date },
  }),
  completedForever: (title: string): NoticeText => ({
    key: 'undo.completedForever',
    params: { title },
  }),
  /** Completing a task with `count` of its prerequisites. */
  completedWith: (title: string, count: number): NoticeText => ({
    key: 'undo.completedWith',
    params: { title, count: String(count) },
  }),
  /** Completing a task and unlinking `count` of its prerequisites. */
  completedUnlinking: (title: string, count: number): NoticeText => ({
    key: 'undo.completedUnlinking',
    params: { title, count: String(count) },
  }),
  uncompleted: (title: string): NoticeText => ({ key: 'undo.uncompleted', params: { title } }),
  renamed: (title: string): NoticeText => ({ key: 'undo.renamed', params: { title } }),
  /** Editing a title with details typed in it: its dates, tags or list changed too. */
  taskChanged: (title: string): NoticeText => ({ key: 'undo.taskChanged', params: { title } }),
  /** An error notice: what was typed in the title of `title` is lost as it closed; `why` is a key. */
  titleNotSaved: (title: string, why: string): NoticeText => ({
    key: 'notices.titleNotSaved',
    params: { title },
    more: why,
  }),
  /** Changing a task's schedule, deadline or prioritize date. */
  dateChanged: (kind: 'schedule' | 'deadline' | 'prioritize', title: string): NoticeText => ({
    key: `undo.${kind}Changed`,
    params: { title },
  }),
  taskMoved: (title: string, list: string): NoticeText => ({
    key: 'undo.taskMoved',
    params: { title, list },
  }),
  listCreated: (title: string): NoticeText => ({ key: 'undo.listCreated', params: { title } }),
  listRenamed: (title: string): NoticeText => ({ key: 'undo.listRenamed', params: { title } }),
  listStyled: (title: string): NoticeText => ({ key: 'undo.listStyled', params: { title } }),
  listMoved: (title: string): NoticeText => ({ key: 'undo.listMoved', params: { title } }),
  tagCreated: (title: string): NoticeText => ({ key: 'undo.tagCreated', params: { title } }),
  tagRenamed: (title: string): NoticeText => ({ key: 'undo.tagRenamed', params: { title } }),
  tagStyled: (title: string): NoticeText => ({ key: 'undo.tagStyled', params: { title } }),
  tagMoved: (title: string): NoticeText => ({ key: 'undo.tagMoved', params: { title } }),
  /** Changing a task's tags in the picker, all at once. */
  tagsChanged: (title: string): NoticeText => ({ key: 'undo.tagsChanged', params: { title } }),
  /** An error notice: `title` was trashed or unshared while its tags were being picked. */
  tagsNotSaved: (title: string): NoticeText => ({ key: 'notices.tagsNotSaved', params: { title } }),
  /** Deleting a tag that no task has; one that tasks have is confirmed first, and has no Undo. */
  tagDeleted: (title: string): NoticeText => ({ key: 'undo.tagDeleted', params: { title } }),
  savedCreated: (title: string): NoticeText => ({ key: 'undo.savedCreated', params: { title } }),
  /** Keeping the changes to a saved preset. */
  savedChanged: (title: string): NoticeText => ({ key: 'undo.savedChanged', params: { title } }),
  savedRenamed: (title: string): NoticeText => ({ key: 'undo.savedRenamed', params: { title } }),
  savedMoved: (title: string): NoticeText => ({ key: 'undo.savedMoved', params: { title } }),
  savedDeleted: (title: string): NoticeText => ({ key: 'undo.savedDeleted', params: { title } }),
  linked: (): NoticeText => ({ key: 'undo.linked' }),
  /** Switching a link between hard and soft. */
  linkKindChanged: (kind: 'hard' | 'soft'): NoticeText => ({
    key: kind === 'soft' ? 'undo.linkMadePreferred' : 'undo.linkMadeRequired',
  }),
  unlinked: (): NoticeText => ({ key: 'undo.unlinked' }),
  /** Removing all the links of a recurring task. */
  linksRemoved: (count: number): NoticeText => ({
    key: 'undo.linksRemoved',
    params: { count: String(count) },
  }),
  /** Setting a task's recurrence: `rule` is how it repeats, in words ("every Sat"). */
  repeatSet: (title: string, rule: string): NoticeText => ({
    key: 'undo.repeatSet',
    params: { title, rule },
  }),
  /** A typed one-off date replacing a task's recurrence: rescheduled, and no longer repeating. */
  repeatReplaced: (title: string): NoticeText => ({
    key: 'undo.repeatReplaced',
    params: { title },
  }),
  /** Clearing a task's recurrence. */
  repeatStopped: (title: string): NoticeText => ({
    key: 'undo.repeatStopped',
    params: { title },
  }),
  reasonEdited: (): NoticeText => ({ key: 'undo.reasonEdited' }),
  invited: (username: string): NoticeText => ({ key: 'undo.invited', params: { username } }),
  removed: (): NoticeText => ({ key: 'undo.removed' }),
  left: (): NoticeText => ({ key: 'undo.left' }),
  subtaskAdded: (title: string): NoticeText => ({ key: 'undo.subtaskAdded', params: { title } }),
  /** Checking or unchecking a subtask. */
  subtaskChecked: (title: string, checked: boolean): NoticeText => ({
    key: checked ? 'undo.subtaskChecked' : 'undo.subtaskUnchecked',
    params: { title },
  }),
  subtaskRenamed: (title: string): NoticeText => ({
    key: 'undo.subtaskRenamed',
    params: { title },
  }),
  subtaskMoved: (title: string): NoticeText => ({ key: 'undo.subtaskMoved', params: { title } }),
  subtaskDeleted: (title: string): NoticeText => ({
    key: 'undo.subtaskDeleted',
    params: { title },
  }),
  /** A task moved to the Trash. */
  taskDeleted: (title: string): NoticeText => ({ key: 'undo.taskDeleted', params: { title } }),
  /** A list moved to the Trash with its `count` tasks. */
  listDeleted: (title: string, count: number): NoticeText => ({
    key: 'undo.listDeleted',
    params: { title, count: String(count) },
  }),
  /** An error notice: Delete on the user's default list, which can't be deleted. */
  defaultListNotDeleted: (title: string): NoticeText => ({
    key: 'notices.defaultListNotDeleted',
    params: { title },
  }),
  /** An error notice: a link the user removed was already there from someone else (or another device), and stays. */
  linkKept: (): NoticeText => ({ key: 'notices.linkKept' }),
  /** An error notice: the browser refused to copy. */
  notCopied: (): NoticeText => ({ key: 'notices.notCopied' }),
  /** A plain notice: `title` restored from the Trash (no Undo). */
  restored: (title: string): NoticeText => ({ key: 'notices.restored', params: { title } }),
  /** A plain notice: `title`, a task in a trashed list, restored with its list `list`. */
  restoredWithList: (title: string, list: string): NoticeText => ({
    key: 'notices.restoredWithList',
    params: { title, list },
  }),
  /** A plain notice: `count` items restored from the Trash together (no Undo). */
  restoredCount: (count: number): NoticeText => ({
    key: 'notices.restoredCount',
    params: { count: String(count) },
  }),
  /** A subtask turned into the prerequisite task `title`. */
  subtaskConverted: (title: string): NoticeText => ({
    key: 'undo.subtaskConverted',
    params: { title },
  }),
};

/** The keys the notices use (checked by keys.test.ts). */
export const NOTICE_KEYS = [
  'undo.taskCreated',
  'undo.createdPrerequisite',
  'undo.createdPostrequisite',
  'undo.hiddenByFilter',
  'undo.completed',
  'undo.completedWith',
  'undo.nextOccurrence',
  'undo.skipped',
  'undo.completedForever',
  'undo.completedUnlinking',
  'undo.uncompleted',
  'undo.renamed',
  'undo.taskChanged',
  'undo.scheduleChanged',
  'undo.deadlineChanged',
  'undo.prioritizeChanged',
  'undo.taskMoved',
  'undo.listCreated',
  'undo.listRenamed',
  'undo.listStyled',
  'undo.listMoved',
  'undo.tagCreated',
  'undo.tagRenamed',
  'undo.tagStyled',
  'undo.tagMoved',
  'undo.tagDeleted',
  'undo.tagsChanged',
  'undo.savedCreated',
  'undo.savedChanged',
  'undo.savedRenamed',
  'undo.savedMoved',
  'undo.savedDeleted',
  'undo.linked',
  'undo.linkMadePreferred',
  'undo.linkMadeRequired',
  'undo.unlinked',
  'undo.linksRemoved',
  'undo.repeatSet',
  'undo.repeatReplaced',
  'undo.repeatStopped',
  'undo.reasonEdited',
  'undo.invited',
  'undo.removed',
  'undo.left',
  'undo.subtaskAdded',
  'undo.subtaskChecked',
  'undo.subtaskUnchecked',
  'undo.subtaskRenamed',
  'undo.subtaskMoved',
  'undo.subtaskDeleted',
  'undo.subtaskConverted',
  'undo.taskDeleted',
  'undo.listDeleted',
  'notices.undo',
  'notices.withMore',
  'notices.defaultListNotDeleted',
  'notices.linkKept',
  'notices.notCopied',
  'notices.tagsNotSaved',
  'notices.titleNotSaved',
  'notices.restored',
  'notices.restoredCount',
  'notices.restoredWithList',
  'notices.dismiss',
  'notices.noAccount',
] as const;

/** The text of the Undo notice for the held action. */
export function noticeOf(held: Held): NoticeText {
  return held.notice;
}

/**
 * The error notice for a failure reported by the app core, such as a held sharing request the
 * server refused when it was finally made.
 */
export function errorNoticeOf(error: unknown): NoticeText {
  if (error instanceof NetworkError) return { key: 'errors.network' };
  if (!(error instanceof ApiError)) return { key: 'errors.unknown' };
  const first = error.errors?.[0];
  // The server refuses an invite to a username with no account as an invalid username.
  if (first?.field === 'username' && first.code === 'invalid') return { key: 'notices.noAccount' };
  return { key: errorKey(first?.code ?? error.code) };
}

/** An error notice stays until dismissed; a plain one goes after the notification duration. */
export type NoticeKind = 'error' | 'plain';

/**
 * The notices without Undo waiting to be shown: errors, and plain notices such as "Restored".
 * Errors can arrive before anything shows them (e.g. a request made as the app starts), so they're
 * kept until a listener subscribes.
 */
export class ErrorNotices {
  private readonly waiting: [NoticeText, NoticeKind][] = [];
  private listener: ((text: NoticeText, kind: NoticeKind) => void) | null = null;

  show(text: NoticeText, kind: NoticeKind = 'error'): void {
    if (this.listener === null) this.waiting.push([text, kind]);
    else this.listener(text, kind);
  }

  /** Shows notices to `listener`, those waiting first. Returns a function that unsubscribes. */
  subscribe(listener: (text: NoticeText, kind: NoticeKind) => void): () => void {
    this.listener = listener;
    for (const [text, kind] of this.waiting.splice(0)) listener(text, kind);
    return () => {
      if (this.listener === listener) this.listener = null;
    };
  }
}
