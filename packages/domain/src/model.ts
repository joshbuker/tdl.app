import type { Recurrence } from './recurrence.ts';

export type Id = string;

export interface Task {
  id: Id;
  listId: Id;
  title: string;
  notes: string;
  /** When the task was completed, as an ISO instant, or null if incomplete. */
  completedAt: string | null;
  /** The day or moment the task is planned for: a calendar date or an RFC 9557 date-time; null when unset. */
  schedule: string | null;
  /** How long the task takes, as an ISO 8601 duration in the unit entered; null when unset. */
  duration: string | null;
  /** When the task is due, as a calendar date or date-time; null when unset. */
  deadline: string | null;
  /** From when the task should be prioritized, as a calendar date or date-time; null when unset. */
  prioritizeDate: string | null;
  /** How the schedule repeats; it only takes effect while the task has a schedule (see isRecurring). */
  recurrence: Recurrence | null;
  /** The slot of the rule the task is on, so a rescheduled occurrence still counts from it; null when not recurring. */
  occurrence: string | null;
  /** The last completion or skip of a recurring task, so its history shows each one; null if none. */
  outcome: Outcome | null;
}

/** A task with when it was added, as an ISO instant. */
export type CreatedTask = Task & { createdAt: string };

/** What happened to a recurring task's occurrence: `occurrence` is the slot it was on, `at` the ISO instant. */
export interface Outcome {
  result: 'completed' | 'skipped' | 'completedForever';
  occurrence: string | null;
  at: string;
}

export type DateField = 'schedule' | 'duration' | 'deadline' | 'prioritizeDate';

export interface List {
  id: Id;
  ownerId: Id;
  title: string;
  /** A hex colour (`#abc` or `#aabbcc`, lower case); '' when none has been chosen. */
  color: string;
  /** One of LIST_ICONS; '' for the default icon. */
  icon: string;
  editorsCanShare: boolean;
}

/** A context a task can be done in, across lists. It looks like a list, and belongs to the user who made it. */
export interface Tag {
  id: Id;
  ownerId: Id;
  title: string;
  /** A hex colour, as a list's; '' when none has been chosen. */
  color: string;
  /** One of LIST_ICONS; '' for the default icon. */
  icon: string;
}

/** One tag on one task. Its own record, so tags added at the same time are all kept. */
export interface Tagging {
  id: Id;
  taskId: Id;
  tagId: Id;
}

/** A checklist item on a task. Its own record, so concurrent edits to different subtasks are all kept. */
export interface Subtask {
  id: Id;
  taskId: Id;
  title: string;
  /** A fractional-indexing key; subtasks sort by it, then by ID. */
  position: string;
  checked: boolean;
}

export type LinkKind = 'hard' | 'soft';

/** "prerequisite must be done before postrequisite". */
export interface Link {
  id: Id;
  prerequisiteId: Id;
  postrequisiteId: Id;
  kind: LinkKind;
  reason: string;
}

export type Role = 'owner' | 'editor' | 'commenter' | 'viewer';

export interface Grant {
  /** The grant record's ID. */
  id: Id;
  userId: Id;
  target: { kind: 'list' | 'task'; id: Id };
  role: Exclude<Role, 'owner'>;
}
