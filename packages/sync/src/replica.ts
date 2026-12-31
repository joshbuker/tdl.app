import {
  buildGraph,
  can,
  canEditTag,
  canMoveTask,
  canRestore,
  canTag,
  canTrashList,
  checkNewLink,
  deviceField,
  firstOccurrence,
  isOccurrence,
  isRecurring,
  listRole,
  sameTitle,
  type DateField,
  newId as domainNewId,
  nextOccurrence,
  orderSubtasks,
  parseDateValue,
  positionAtEnd,
  positionsForMove,
  roleAllows,
  validateField,
  validateListInput,
  validateSetting,
  validateTaskInput,
  visibleTaskIds,
  withTrashedAsCompleted,
  type FieldError,
  type Id,
  type LinkKind,
  type LinkRejection,
  type OccurrenceContext,
  type Outcome,
  type Recurrence,
  type Subtask,
  type Task,
  type Validated,
} from '@tdl/domain';
import { Gate } from './gate.ts';
import { createClock, deviceOf, type Clock } from './hlc.ts';
import { platformSchedule, type Schedule } from './http-transport.ts';
import { byHlc, chainKey, chainOf, parseFeedEntry, replacesOf, type ContentChange, type FeedEntry, type JsonValue, type MetaChange, type Operation, type PullPage, type PushResult, type RecordRef, type UnknownEntry } from './operations.ts';
import { accessData, historyOf, listTrashMark, materialize, recordTitle, tagIdsOf, type DeviceState, type HistoryEntry } from './state.ts';
import { forgetOps, purgeOps, type ActionId, type FeedOp, type HeldGroup, type RejectedOp, type ReplicaStore } from './store.ts';
import { InvalidReplyError, NetworkError, RefusedError, SessionError, VersionError, type Transport } from './transport.ts';
import { compareProtocol } from './version.ts';

/**
 * `stuck`: the server refused the sync for another reason, given by `statusReason`; `invalid-reply`
 * when its reply couldn't be read, and `unknown` for any other failure (e.g. of the store). `app-outdated`
 * and `server-outdated`: the protocol versions are incompatible. Neither drops pending changes.
 */
export type ReplicaStatus = 'ok' | 'offline' | 'logged-out' | 'revoked' | 'stuck' | 'app-outdated' | 'server-outdated';

export interface ReplicaOptions {
  store: ReplicaStore;
  transport: Transport;
  userId: Id;
  deviceId: string;
  /** Milliseconds since the epoch. Defaults to Date.now. */
  now?: () => number;
  newId?: () => Id;
  /**
   * Receives errors from live syncs that are not network or session failures (a failing store,
   * or a bug). Defaults to rethrowing them as an unhandled rejection, so they are not hidden.
   */
  onError?: (error: unknown) => void;
  /**
   * Hears of a link the user removed while it was merged into one the server already had: that one,
   * `linkId`, wasn't removed. The user may not know it's there.
   */
  onLinkKept?: (linkId: Id) => void;
  /** Runs the retries of live syncs that failed on the device. Defaults to the platform's setTimeout. */
  schedule?: Schedule;
}

// How long a live sync that failed on the device (e.g. its storage is full) waits before the next try: twice as long each time.
const MIN_RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;

const rethrow = (error: unknown): void => {
  // An unhandled rejection: ES has no queueMicrotask, and this package uses no platform globals.
  void Promise.reject(error instanceof Error ? error : new Error(String(error)));
};

/**
 * `action`: holds the edit with the others of that user action, so they can be undone together
 * (see `heldAction`). Without one the edit goes straight to the outbox.
 */
export interface EditOptions {
  action?: ActionId;
  /**
   * Per field, the operation whose value the editor started from (null: nothing had set it), so
   * the edit replaces that one and not a change that arrived since. Later saves of the same typing
   * pass the same one: each replaces the save before it. Fields left out use the current one.
   */
  basedOn?: Readonly<Record<string, Id | null>>;
}

/** For an edit that makes a record: `id`, a new one from `newId`, lets later edits name the record without waiting for this one. */
export interface CreateOptions extends EditOptions {
  id?: Id;
}

/** An operation as an edit makes it: `emit` gives all of an edit's operations their action. */
type NewOperation = Omit<Operation, 'action'>;

const PUSH_MAX_OPS = 500;
/** Kept under the server's 1 MiB body limit, counting every character as three bytes (an upper bound on UTF-8). */
export const PUSH_MAX_ESTIMATED_BYTES = 768 * 1024;
const PULL_LIMIT = 500;

const forbidden = (field: string): { ok: false; errors: FieldError[] } => ({ ok: false, errors: [{ field, code: 'forbidden' }] });
const invalid = (field: string): { ok: false; errors: FieldError[] } => ({ ok: false, errors: [{ field, code: 'invalid' }] });
const done: Validated<void> = { ok: true, value: undefined };

/** Changes that have nothing left to do once their record is gone. */
const DROPPED_IF_GONE: readonly MetaChange['kind'][] = ['deletePermanently', 'deleteTag', 'removeTagging'];

/** What happened to the task's current slot: its occurrence, or its schedule if it has none. */
function outcomeOf(task: Task, result: Outcome['result'], ctx: OccurrenceContext): Outcome {
  return { result, occurrence: task.occurrence ?? task.schedule, at: ctx.now.toString() };
}

/**
 * Whether `start` (a stored date value) can be the rule's first occurrence: one of its days, timed
 * exactly when the rule is, at the rule's time in its own zone (a time a clock change skips moves
 * later, as the rule's slots do).
 */
function startsRule(rule: Recurrence, start: string): boolean {
  const value = parseDateValue(start);
  if (value === null || (value.kind === 'dateTime') !== (rule.time !== undefined)) return false;
  if (value.kind === 'date') return isOccurrence(rule, value.date);
  const day = value.at.toPlainDate();
  const [hour, minute] = (rule.time as string).split(':').map(Number) as [number, number];
  const slot = Temporal.ZonedDateTime.from(
    { year: day.year, month: day.month, day: day.day, hour, minute, timeZone: value.at.timeZoneId },
    { disambiguation: 'compatible' },
  );
  return Temporal.Instant.compare(slot.toInstant(), value.at.toInstant()) === 0 && isOccurrence(rule, day);
}

/** The operations of one chain (see `chainOf`) among `ops`. */
function* chainIn(ops: Iterable<Operation>, record: RecordRef, field: string): Iterable<Operation> {
  const key = chainKey(record, field);
  for (const op of ops) if (op.record.id === record.id && chainOf(op) === key) yield op;
}

/** Whether `ops` remove the link. */
const removes = (ops: readonly Operation[], linkId: Id): boolean => ops.some((op) => op.record.type === 'link' && op.record.id === linkId && op.meta?.kind === 'removeLink');

/** The operation with the highest clock. */
function latestOf(ops: Iterable<Operation>): Operation | undefined {
  let latest: Operation | undefined;
  for (const op of ops) if (latest === undefined || byHlc(op, latest) > 0) latest = op;
  return latest;
}

/** A domain value as the JSON an operation carries. */
const toJson = (value: Recurrence | Outcome): JsonValue => value as unknown as JsonValue;

/**
 * One device's copy of the user's data: confirmed operations from the feed, pending operations
 * in an outbox, at most one held group, and rejected ones. The state is always recomputed from
 * confirmed, pending and held operations. Edits apply at once; `sync` pushes the outbox and pulls
 * the feed. A held group (one user action's edits) is never pushed: `applyHeld` moves it to the
 * outbox and `undoHeld` drops it.
 */
export class Replica {
  /** What the store and the transport are reached through, so nothing gets past `close`. */
  private readonly gate = new Gate();
  private readonly store: ReplicaStore;
  private transport: Transport;
  private readonly userId: Id;
  private readonly deviceId: string;
  private readonly now: () => number;
  private readonly newId: () => Id;
  private readonly onError: (error: unknown) => void;
  private readonly clock: Clock;
  /** Local operations being stored, not shown yet (see `emit`). */
  private storing: Operation[] = [];
  /** The state with `storing` applied, built when a check first needs it (see `latest`). */
  private checked: DeviceState | null = null;
  /** Why writes failed, by operation, while other edits are still storing (see `emit`). */
  private failedWrites = new Map<Operation, unknown>();
  /** Counts wipes, so an edit whose write ends after one is dropped with everything else. */
  private wipes = 0;
  /**
   * Local links folded into the server's (or being folded), by ID, with the server's link. Their
   * operations left in the outbox are never sent: `foldLeftovers` folds them.
   */
  private folded = new Map<Id, Id>();
  /** The operations a fold re-issued, by their old IDs, so edits that named those name the new ones. */
  private reissued = new Map<Id, Id>();
  /** Whether `foldLeftovers` is running. */
  private folding = false;
  /** A fold whose copies are stored, but whose originals may still be in the store too. */
  private unfinishedFold: { localId: Id; existingId: Id; originals: Operation[]; copies: Operation[]; reissued: Map<Id, Id> } | null = null;

  /** By operation ID, so a page pulled twice, or a pushed op echoed by the feed, appears once. */
  private confirmed = new Map<Id, FeedOp>();
  private outbox: Operation[] = [];
  /** The held group as shown: its operations are stored. */
  private held: HeldGroup | null = null;
  /**
   * The action held once every queued step has run (see `enqueue`), set as each edit starts, so
   * an edit made before an earlier one is stored still knows whether to apply its group first.
   */
  private holding: ActionId | null = null;
  /** The operations of `holding`, stored or not: what `undoHeld` would drop. */
  private undoable: Operation[] = [];
  /**
   * Operations dropped by Undo, or about to be, with what each replaced: no later edit names them.
   * An edit made while an Undo is failing can't know the outcome, so it may skip the held
   * operation; that's accepted.
   */
  private undone = new Map<Id, Id | null>();
  /** What each Undo still running would drop: the same group twice, if it was asked for twice. */
  private undoing: Operation[][] = [];
  /** Steps that hold, apply or undo, run one at a time in the order they were asked for. */
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;
  private refused: RejectedOp[] = [];
  private cursor = 0;
  private current: DeviceState = materialize([]);
  private currentStatus: ReplicaStatus = 'ok';
  private currentReason: string | null = null;

  private readonly listeners = new Set<() => void>();

  /** How many live subscriptions are running: while any is, local edits are pushed as they happen. */
  private live = 0;
  private running: Promise<void> | null = null;
  private readonly schedule: Schedule;
  private readonly onLinkKept: (linkId: Id) => void;
  /** Syncs in a row that failed on the device, not at the server or on the way (see `retryLater`). */
  private failures = 0;
  private cancelRetry: (() => void) | null = null;
  /** Counts sync requests, so a run can tell whether another came in while it ran. */
  private requests = 0;

  private constructor(options: ReplicaOptions) {
    this.store = this.gate.store(options.store);
    this.transport = this.gate.transport(options.transport);
    this.userId = options.userId;
    this.deviceId = options.deviceId;
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? domainNewId;
    this.onError = options.onError ?? rethrow;
    this.schedule = options.schedule ?? platformSchedule;
    this.onLinkKept = options.onLinkKept ?? (() => undefined);
    this.clock = createClock(options.deviceId, this.now);
  }

  /** Opens the stored replica, or starts an empty one if none is stored for this user and device. */
  static async open(options: ReplicaOptions): Promise<Replica> {
    const replica = new Replica(options);
    const stored = await replica.store.load();
    if (stored?.userId === options.userId && stored.deviceId === options.deviceId) {
      replica.cursor = stored.cursor;
      for (const op of stored.confirmed) replica.confirmed.set(op.id, op);
      // A group held when the app closed is applied now, before anything syncs.
      const held = stored.held?.ops ?? [];
      if (held.length > 0) await replica.store.releaseHeld();
      replica.outbox = [...stored.pending, ...held];
      replica.refused = stored.rejected.filter((r) => !replica.describesDevice(r.op));
      // Listed by a build that didn't drop these when refused (see `applyResult`).
      try {
        for (const { op } of stored.rejected) if (replica.describesDevice(op)) await replica.store.removeRejected(op.id);
      } catch (error) {
        // They aren't listed either way, and the next start tries again.
        replica.onError(error);
      }
      for (const op of [...stored.confirmed, ...replica.outbox, ...stored.rejected.map((r) => r.op)]) {
        replica.receive(op.hlc);
      }
      await replica.reparseUnknown(stored.unknown, stored.cursor);
      replica.recompute();
    } else {
      await replica.store.init(options.userId, options.deviceId);
    }
    return replica;
  }

  // Reads

  state(): DeviceState {
    return this.current;
  }

  history(taskId: Id): HistoryEntry[] {
    return historyOf(this.merged(), taskId);
  }

  /**
   * The operation that gave a field of a record its current value, or null if none has: what an
   * editor showing that value passes as `basedOn`.
   */
  writer(record: RecordRef, field: string): Id | null {
    return latestOf(chainIn(this.merged(), record, field))?.id ?? null;
  }

  pending(): Operation[] {
    return [...this.outbox];
  }

  /**
   * What the user made that hasn't synced: the outbox, with edits still being stored on the device
   * (but not held ones), without this device's description, which the app writes by itself.
   */
  userPending(): Operation[] {
    const storing = this.storing.filter((op) => op.action !== this.holding);
    return [...this.outbox, ...storing].filter((op) => !this.describesDevice(op));
  }

  /** The action whose edits are held, or null if none is. */
  heldAction(): ActionId | null {
    return this.held?.action ?? null;
  }

  /**
   * Whether an edit made now without an action would apply held edits before their Undo is over.
   * Unlike `heldAction`, this counts edits still being stored.
   */
  holdsEdits(): boolean {
    return this.holding !== null || this.held !== null;
  }

  rejected(): RejectedOp[] {
    return [...this.refused];
  }

  status(): ReplicaStatus {
    return this.currentStatus;
  }

  /** While `stuck`, the code the server refused the sync with; otherwise null. */
  statusReason(): string | null {
    return this.currentReason;
  }

  /**
   * Calls `listener` after the state, the status or the rejected list changes: once per local edit,
   * per push batch, per pulled page, per status change, and per link folded into one the server
   * already had (see `foldLink`), whichever of those it happens in. Returns a function that unsubscribes.
   * A listener that throws goes to `onError` and doesn't stop the others.
   */
  onChange(listener: () => void): () => void {
    // Wrapped, so subscribing the same function twice gives two independent subscriptions.
    const entry = (): void => {
      listener();
    };
    this.listeners.add(entry);
    return () => {
      this.listeners.delete(entry);
    };
  }

  // Local edits

  /** A new action, to pass to the edits of one user action (see `EditOptions`). */
  newAction(): ActionId {
    return this.newId();
  }

  async createList(title: string, options?: CreateOptions): Promise<Validated<Id>> {
    const input = validateListInput({ title });
    if (!input.ok) return input;
    const id = options?.id ?? this.newId();
    const record: RecordRef = { type: 'list', id };
    await this.emit([
      this.meta(record, { kind: 'createList' }),
      this.content(record, { field: 'title', value: input.value.title }),
    ], options);
    return { ok: true, value: id };
  }

  async createTask(listId: Id, title: string, notes = '', options?: CreateOptions): Promise<Validated<Id>> {
    const access = accessData(this.latest);
    const list = this.latest.lists.get(listId);
    const role = listRole(access, this.userId, listId);
    if (list === undefined || role === null || !roleAllows(role, 'addTask', 'list', list)) return forbidden('listId');
    const input = validateTaskInput({ title, notes });
    if (!input.ok) return input;
    const id = options?.id ?? this.newId();
    const record: RecordRef = { type: 'task', id };
    const ops = [this.meta(record, { kind: 'createTask', listId }), this.content(record, { field: 'title', value: input.value.title })];
    if (input.value.notes !== '') ops.push(this.content(record, { field: 'notes', value: input.value.notes }));
    await this.emit(ops, options);
    return { ok: true, value: id };
  }

  /** Clearing the schedule of a task with a recurrence clears the recurrence too, in the same edit. */
  async setTaskField(taskId: Id, field: 'title' | 'notes' | 'completedAt' | DateField, value: unknown, options?: EditOptions): Promise<Validated<void>> {
    if (!can(accessData(this.latest), this.userId, 'edit', taskId)) return forbidden('taskId');
    const valid = validateField('task', field, value);
    if (!valid.ok) return valid;
    const record: RecordRef = { type: 'task', id: taskId };
    const ops = [this.content(record, { field, value: valid.value as ContentChange['value'] }, options)];
    if (field === 'schedule' && valid.value === null && (this.taskOf(taskId)?.recurrence ?? null) !== null) {
      ops.push(this.content(record, { field: 'recurrence', value: null }, options));
    }
    await this.emit(ops, options);
    return done;
  }

  /**
   * Sets or clears the task's recurrence. Setting it also sets the schedule and the occurrence to
   * the rule's first occurrence (keeping a schedule that is one), and is refused `linked` while a
   * live link touches the task. Clearing it writes the rule only. `start` names the first
   * occurrence instead ("every monday starting jan 11", typed): it must be one of the rule's days,
   * with a time exactly when the rule has one, else `invalid` on the schedule.
   */
  async setRecurrence(
    taskId: Id,
    rule: Recurrence | null,
    ctx: OccurrenceContext,
    options?: EditOptions & { start?: string },
  ): Promise<Validated<void>> {
    const task = this.taskOf(taskId);
    if (task === undefined || !can(accessData(this.latest), this.userId, 'edit', taskId)) return forbidden('taskId');
    const record: RecordRef = { type: 'task', id: taskId };
    if (rule === null) {
      await this.emit([this.content(record, { field: 'recurrence', value: null }, options)], options);
      return done;
    }
    const valid = validateField('task', 'recurrence', rule);
    if (!valid.ok) return valid;
    // Only links the user sees count: they can remove those (visibility-scoped-graph.md).
    const visible = visibleTaskIds(accessData(this.latest), this.userId);
    for (const link of this.latest.links.values()) {
      if (!visible.has(link.prerequisiteId) || !visible.has(link.postrequisiteId)) continue;
      if (link.prerequisiteId === taskId || link.postrequisiteId === taskId) return { ok: false, errors: [{ field: 'recurrence', code: 'linked' }] };
    }
    const checked = valid.value as Recurrence;
    const start = options?.start;
    if (start !== undefined && !startsRule(checked, start)) return invalid('schedule');
    const first = start ?? firstOccurrence(checked, task.schedule, ctx);
    await this.emit([
      this.content(record, { field: 'recurrence', value: toJson(checked) }, options),
      this.content(record, { field: 'schedule', value: first }, options),
      this.content(record, { field: 'occurrence', value: first }, options),
    ], options);
    return done;
  }

  /**
   * Completes or skips a recurring task's current occurrence: the schedule and the occurrence move
   * to the next one, every checked subtask is unchecked, and the outcome records what happened to
   * the slot. Returns the new schedule. `invalid` unless the task recurs.
   */
  async completeOccurrence(taskId: Id, result: 'completed' | 'skipped', ctx: OccurrenceContext, options?: EditOptions): Promise<Validated<string>> {
    const task = this.recurringTask(taskId);
    if (!task.ok) return task;
    const record: RecordRef = { type: 'task', id: taskId };
    const next = nextOccurrence(task.value, ctx);
    const ops = [
      this.content(record, { field: 'schedule', value: next }, options),
      this.content(record, { field: 'occurrence', value: next }, options),
      this.content(record, { field: 'outcome', value: toJson(outcomeOf(task.value, result, ctx)) }, options),
    ];
    for (const subtask of this.subtasksOf(taskId)) {
      if (subtask.checked) ops.push(this.content({ type: 'subtask', id: subtask.id }, { field: 'checked', value: false }));
    }
    await this.emit(ops, options);
    return { ok: true, value: next };
  }

  /** Completes a recurring task without bringing it back. Its rule stays; `invalid` unless the task recurs. */
  async completeForever(taskId: Id, ctx: OccurrenceContext, options?: EditOptions): Promise<Validated<void>> {
    const task = this.recurringTask(taskId);
    if (!task.ok) return task;
    const record: RecordRef = { type: 'task', id: taskId };
    await this.emit([
      this.content(record, { field: 'completedAt', value: ctx.now.toString() }, options),
      this.content(record, { field: 'outcome', value: toJson(outcomeOf(task.value, 'completedForever', ctx)) }, options),
    ], options);
    return done;
  }

  async setListField(listId: Id, field: 'title' | 'color' | 'icon', value: unknown, options?: EditOptions): Promise<Validated<void>> {
    const list = this.latest.lists.get(listId);
    const role = listRole(accessData(this.latest), this.userId, listId);
    if (list === undefined || role === null || !roleAllows(role, 'edit', 'list', list)) return forbidden('listId');
    const valid = validateField('list', field, value);
    if (!valid.ok) return valid;
    await this.emit([this.content({ type: 'list', id: listId }, { field, value: valid.value as ContentChange['value'] }, options)], options);
    return done;
  }

  /** Only the user's orders and their saved presets are ever held; other settings have no Undo, so callers pass no action. */
  async setSetting(field: string, value: unknown, options?: EditOptions): Promise<Validated<void>> {
    const valid = validateSetting(field, value);
    if (!valid.ok) return valid;
    await this.emit([this.content({ type: 'settings', id: this.userId }, { field, value: valid.value }, options)], options);
    return done;
  }

  /** A task in the Trash, on its own or with its list, can't be moved: only restoring takes it out. */
  async moveTask(taskId: Id, listId: Id, options?: EditOptions): Promise<Validated<void>> {
    if (this.latest.trash.tasks.has(taskId)) return invalid('taskId');
    if (!canMoveTask(accessData(this.latest), this.userId, taskId, listId)) return forbidden('listId');
    const record: RecordRef = { type: 'task', id: taskId };
    await this.emit([this.meta(record, { kind: 'moveTask', listId, replaces: this.currentWriter(record, '@list') })], options);
    return done;
  }

  async addLink(
    prerequisiteId: Id,
    postrequisiteId: Id,
    kind: LinkKind = 'hard',
    reason = '',
    options?: EditOptions,
  ): Promise<{ ok: true; id: Id } | { ok: false; rejection: LinkRejection }> {
    const access = accessData(this.latest);
    // Trashed tasks' links count for cycles, so restoring a task never closes one; the tasks count
    // as completed, so paths through them don't make a link redundant.
    const { tasks, links, trash } = this.latest;
    // Links with a recurring end count for cycles too, so "Stop repeating" never closes one.
    const graph = buildGraph(withTrashedAsCompleted(tasks.values(), trash.tasks.values()), [...links.values(), ...trash.links.values()], { keepRecurringLinks: true });
    const check = checkNewLink(graph, prerequisiteId, postrequisiteId, (id) => can(access, this.userId, 'edit', id));
    if (!check.ok) return check;
    const id = this.newId();
    const record: RecordRef = { type: 'link', id };
    // Defaults ('hard', '') come from materialize, so only values the user chose are sent, and
    // folding into a duplicate link never overwrites a collaborator's values with defaults.
    const ops = [this.meta(record, { kind: 'createLink', prerequisiteId, postrequisiteId })];
    if (kind !== 'hard') ops.push(this.content(record, { field: 'kind', value: kind }));
    if (reason !== '') ops.push(this.content(record, { field: 'reason', value: reason }));
    await this.emit(ops, options);
    return { ok: true, id };
  }

  async removeLink(linkId: Id, options?: EditOptions): Promise<Validated<void>> {
    if (!this.canEditLink(linkId)) return forbidden('linkId');
    await this.emit([this.meta({ type: 'link', id: linkId }, { kind: 'removeLink' })], options);
    return done;
  }

  async setLinkField(linkId: Id, field: 'kind' | 'reason', value: unknown, options?: EditOptions): Promise<Validated<void>> {
    if (!this.canEditLink(linkId)) return forbidden('linkId');
    const valid = validateField('link', field, value);
    if (!valid.ok) return valid;
    await this.emit([this.content({ type: 'link', id: linkId }, { field, value: valid.value as ContentChange['value'] }, options)], options);
    return done;
  }

  /** Adds a subtask at the end of the task's checklist. Needs edit on the task. */
  async addSubtask(taskId: Id, title: string, options?: EditOptions): Promise<{ ok: true; id: Id } | { ok: false; errors: FieldError[] }> {
    if (!can(accessData(this.latest), this.userId, 'edit', taskId)) return forbidden('taskId');
    // A trashed task's checklist is read-only, as its subtasks' edits are refused (they aren't live).
    if (this.latest.trash.tasks.has(taskId)) return invalid('taskId');
    const valid = validateField('subtask', 'title', title);
    if (!valid.ok) return valid;
    const id = this.newId();
    const record: RecordRef = { type: 'subtask', id };
    // `checked` defaults to false in materialize, so it isn't sent.
    await this.emit([
      this.meta(record, { kind: 'createSubtask', taskId }),
      this.content(record, { field: 'title', value: valid.value as string }),
      this.content(record, { field: 'position', value: positionAtEnd(this.subtasksOf(taskId)) }),
    ], options);
    return { ok: true, id };
  }

  async setSubtaskField(subtaskId: Id, field: 'title' | 'checked', value: string | boolean, options?: EditOptions): Promise<Validated<void>> {
    const refused = this.subtaskRefusal(subtaskId);
    if (refused !== null) return refused;
    const valid = validateField('subtask', field, value);
    if (!valid.ok) return valid;
    await this.emit([this.content({ type: 'subtask', id: subtaskId }, { field, value: valid.value as ContentChange['value'] }, options)], options);
    return done;
  }

  /** Moves a subtask to `toIndex` in its task's checklist order. A move to where it is changes nothing. */
  async moveSubtask(subtaskId: Id, toIndex: number, options?: EditOptions): Promise<Validated<void>> {
    const refused = this.subtaskRefusal(subtaskId);
    if (refused !== null) return refused;
    const subtask = this.latest.subtasks.get(subtaskId);
    if (subtask === undefined) return forbidden('subtaskId');
    const changes = positionsForMove(this.subtasksOf(subtask.taskId), subtaskId, toIndex);
    if (changes.length === 0) return done;
    await this.emit(changes.map(({ id, position }) => this.content({ type: 'subtask', id }, { field: 'position', value: position })), options);
    return done;
  }

  async removeSubtask(subtaskId: Id, options?: EditOptions): Promise<Validated<void>> {
    const refused = this.subtaskRefusal(subtaskId);
    if (refused !== null) return refused;
    await this.emit([this.meta({ type: 'subtask', id: subtaskId }, { kind: 'removeSubtask' })], options);
    return done;
  }

  /** Removes a subtask that became the task `taskId`, which its history then names. */
  async convertSubtask(subtaskId: Id, taskId: Id, options?: EditOptions): Promise<Validated<void>> {
    const refused = this.subtaskRefusal(subtaskId);
    if (refused !== null) return refused;
    const valid = validateField('subtask', 'convertedTo', taskId);
    if (!valid.ok) return valid;
    const record: RecordRef = { type: 'subtask', id: subtaskId };
    await this.emit([this.content(record, { field: 'convertedTo', value: taskId }), this.meta(record, { kind: 'removeSubtask' })], options);
    return done;
  }

  /** Without a colour, none is written: `listColor` derives one from the ID, so every device shows the same. */
  async createTag(input: { title: string; color?: string; icon?: string }, options?: CreateOptions): Promise<Validated<Id>> {
    const id = options?.id ?? this.newId();
    const record: RecordRef = { type: 'tag', id };
    const ops = [this.meta(record, { kind: 'createTag' })];
    const errors: FieldError[] = [];
    for (const field of ['title', 'color', 'icon'] as const) {
      if (field !== 'title' && input[field] === undefined) continue;
      const valid = validateField('tag', field, input[field]);
      if (valid.ok) ops.push(this.content(record, { field, value: valid.value as string }));
      else errors.push(...valid.errors);
    }
    if (errors.length > 0) return { ok: false, errors };
    await this.emit(ops, options);
    return { ok: true, value: id };
  }

  /**
   * The tag with this title, ignoring case, or null: for a new tag, so that none is made twice.
   * Unlike `state`, it knows of edits still being stored, and leaves out those being undone.
   */
  tagTitled(title: string): Id | null {
    const { tags } = this.undoing.length === 0 ? this.latest : this.materialize(this.storing, (op) => !this.undone.has(op.id));
    for (const tag of tags.values()) if (sameTitle(tag.title, title)) return tag.id;
    return null;
  }

  /** Needs to be the tag's owner, as deleting it does. A tag the user can't see is refused as one that doesn't exist. */
  async setTagField(tagId: Id, field: 'title' | 'color' | 'icon', value: unknown, options?: EditOptions): Promise<Validated<void>> {
    if (!canEditTag(accessData(this.latest), this.userId, tagId)) return forbidden('tagId');
    const valid = validateField('tag', field, value);
    if (!valid.ok) return valid;
    await this.emit([this.content({ type: 'tag', id: tagId }, { field, value: valid.value as ContentChange['value'] }, options)], options);
    return done;
  }

  /** Deletes a tag, which takes it off every task. It can't be restored. */
  async deleteTag(tagId: Id, options?: EditOptions): Promise<Validated<void>> {
    if (!canEditTag(accessData(this.latest), this.userId, tagId)) return forbidden('tagId');
    await this.emit([this.meta({ type: 'tag', id: tagId }, { kind: 'deleteTag' })], options);
    return done;
  }

  /** Puts a tag on a task. On one that has it already, there's nothing to do. */
  async addTag(taskId: Id, tagId: Id, options?: EditOptions): Promise<Validated<void>> {
    const refused = this.taggingRefusal(taskId, tagId);
    if (refused !== null) return refused;
    if (tagIdsOf(this.latest, taskId).has(tagId)) return done;
    await this.emit([this.meta({ type: 'tagging', id: this.newId() }, { kind: 'createTagging', taskId, tagId })], options);
    return done;
  }

  /** Takes a tag off a task: every tagging of the pair, as two devices may each have added one. */
  async removeTag(taskId: Id, tagId: Id, options?: EditOptions): Promise<Validated<void>> {
    const refused = this.taggingRefusal(taskId, tagId);
    if (refused !== null) return refused;
    const taggings = [...this.latest.taggings.values()].filter((tagging) => tagging.taskId === taskId && tagging.tagId === tagId);
    if (taggings.length === 0) return done;
    await this.emit(taggings.map(({ id }) => this.meta({ type: 'tagging', id }, { kind: 'removeTagging' })), options);
    return done;
  }

  /** Moves a task to the Trash. Needs the right to delete it: the owner, or an editor through its list. */
  async trashTask(taskId: Id, options?: EditOptions): Promise<Validated<void>> {
    if (!this.latest.tasks.has(taskId) || !can(accessData(this.latest), this.userId, 'deleteTask', taskId)) return forbidden('taskId');
    await this.emit([this.trashMark({ type: 'task', id: taskId }, 'trash')], options);
    return done;
  }

  /** Moves a list, and with it its tasks, to the Trash. Only its owner may. The default list's check is the app's and the server's. */
  async trashList(listId: Id, options?: EditOptions): Promise<Validated<void>> {
    if (!this.latest.lists.has(listId) || !canTrashList(accessData(this.latest), this.userId, listId)) return forbidden('listId');
    await this.emit([this.trashMark({ type: 'list', id: listId }, 'trash')], options);
    return done;
  }

  /**
   * Restores a trashed task. A task in a trashed list is restored by restoring the list, together
   * with the task's own mark if it was trashed on its own first. Not held: it has no Undo.
   */
  async restoreTask(taskId: Id): Promise<Validated<void>> {
    const task = this.latest.trash.tasks.get(taskId);
    if (task === undefined) return invalid('taskId');
    const listTrashed = listTrashMark(this.latest, task.listId) !== undefined;
    if (!canRestore(accessData(this.latest), this.userId, { type: 'task', id: taskId, listTrashed })) return forbidden('taskId');
    const ops: NewOperation[] = [];
    if (listTrashed) ops.push(this.trashMark({ type: 'list', id: task.listId }, 'restore'));
    if (task.trashed !== null) ops.push(this.trashMark({ type: 'task', id: taskId }, 'restore'));
    await this.emit(ops);
    return done;
  }

  /** Restores a trashed list with its tasks (except those trashed on their own). Only its owner may. Not held. */
  async restoreList(listId: Id): Promise<Validated<void>> {
    if (!this.latest.trash.lists.has(listId)) return invalid('listId');
    if (!canRestore(accessData(this.latest), this.userId, { type: 'list', id: listId })) return forbidden('listId');
    await this.emit([this.trashMark({ type: 'list', id: listId }, 'restore')]);
    return done;
  }

  /**
   * Permanently deletes a trashed task or list, with the same right as trashing it. Only items in
   * the Trash, and not a task in a trashed list (it goes with its list). Not held.
   */
  async deletePermanently(record: { type: 'task' | 'list'; id: Id }): Promise<Validated<void>> {
    const { trash } = this.latest;
    const access = accessData(this.latest);
    if (record.type === 'task') {
      const task = trash.tasks.get(record.id);
      if (task === undefined || listTrashMark(this.latest, task.listId) !== undefined) return invalid('id');
      if (!canRestore(access, this.userId, { type: 'task', id: record.id, listTrashed: false })) return forbidden('id');
    } else {
      if (!trash.lists.has(record.id)) return invalid('id');
      if (!canRestore(access, this.userId, { type: 'list', id: record.id })) return forbidden('id');
    }
    await this.emit([this.meta(record, { kind: 'deletePermanently' })]);
    return done;
  }

  /** Moves the held group, if any, to the outbox, which syncs as usual. */
  applyHeld(): Promise<void> {
    this.holding = null;
    this.undoable = [];
    const released = this.started(this.store.releaseHeld());
    return this.enqueue(async () => {
      if (await this.release(released)) this.notify();
    });
  }

  /**
   * Drops the held group, if any: it was never sent, so nothing else needs undoing. Given an
   * `action`, only if that is the one held: a later edit may have taken its place.
   */
  undoHeld(action?: ActionId): Promise<void> {
    if (action !== undefined && this.holding !== action) return Promise.resolve();
    this.holding = null;
    const ops = this.undoable;
    for (const op of ops) this.undone.set(op.id, replacesOf(op) ?? null);
    this.undoing.push(ops);
    const wipes = this.wipes;
    const dropped = this.started(this.store.dropHeld());
    return this.enqueue(async () => {
      try {
        await dropped;
      } catch (error) {
        this.undoing.splice(this.undoing.indexOf(ops), 1);
        // Still held after all, unless another Undo of the same group dropped it, or still may.
        if (this.held !== null && !this.undoing.includes(ops)) for (const op of ops) this.undone.delete(op.id);
        throw error;
      }
      this.undoing.splice(this.undoing.indexOf(ops), 1);
      if (this.undoable === ops) this.undoable = [];
      if (this.wipes !== wipes || this.held === null) return;
      this.held = null;
      this.recompute();
      // A link whose removal was held while it merged (see `foldLeftovers`) is merged now.
      if (this.outbox.some((op) => this.onFoldedLink(op))) this.pushIfLive();
    });
  }

  /** Forgets a rejected operation, by its operation ID. */
  async discardRejected(opId: Id): Promise<void> {
    await this.store.removeRejected(opId);
    this.refused = this.refused.filter((r) => r.op.id !== opId);
    this.notify();
  }

  // Sync

  /**
   * Pushes the outbox, then pulls the feed until it is caught up. A call made while another is
   * running is coalesced into one more run after it. Network, session, version, refused and unreadable-reply failures set `status`
   * rather than throwing.
   */
  sync(): Promise<void> {
    this.requests += 1;
    if (this.running !== null) return this.running;
    const run = async (): Promise<void> => {
      // Starts on the next microtask, so `running` is set first: a sync asked for during this one
      // (e.g. by a transport that reports the feed grew while the push is still being answered)
      // is coalesced instead of starting another.
      await Promise.resolve();
      try {
        let handled: number;
        do {
          handled = this.requests;
          await this.syncOnce();
          // With no session left, asking again would only be refused again, or be under another user's.
        } while (this.requests !== handled && this.currentStatus !== 'revoked' && this.currentStatus !== 'logged-out' && !this.gate.closed);
      } catch (error) {
        // Once closed, how the sync ended is nobody's concern.
        if (!this.gate.closed) throw error;
      } finally {
        this.running = null;
      }
    };
    this.running = run();
    return this.running;
  }

  /**
   * Syncs whenever the transport says the feed grew, and after each local edit. Returns a function
   * that stops it.
   */
  startLive(): () => void {
    this.live += 1;
    const unsubscribe = this.transport.subscribe(() => {
      this.syncInBackground();
    });
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      this.live -= 1;
      if (this.live === 0) this.stopRetry();
      unsubscribe();
    };
  }

  /**
   * Syncs through `transport` from now on, e.g. with the new session after logging in again. The
   * status starts again from `ok`; the next sync sets it. Live updates already started keep the
   * old transport: stop them first, and start them again after.
   */
  useTransport(transport: Transport): void {
    this.transport = this.gate.transport(transport);
    this.setStatus('ok');
  }

  /**
   * Ends this replica for good, e.g. when its user logs out: from now on it writes nothing to the
   * store and sends nothing, whatever a sync is in the middle of, and later edits reject with
   * `ReplicaClosedError`. A running sync ends without an error or a new status. Resolves once the
   * store writes already started have ended, without waiting for the network, so the store can then
   * be wiped or given to another replica.
   */
  close(): Promise<void> {
    this.stopRetry();
    return this.gate.close();
  }

  /** Whether it was closed: it takes no edits and never syncs again. */
  closed(): boolean {
    return this.gate.closed;
  }

  private syncInBackground(): void {
    // Classified failures already set `status`; anything else has set `stuck` and goes to onError.
    // A run of failures is reported once, not at every retry.
    this.sync().catch((error: unknown) => {
      if (this.failures <= 1) this.onError(error);
    });
  }

  /**
   * A live sync failed on the device: it's tried again by itself, waiting longer each time, since
   * nothing else may come along to start one. A sync the server refused isn't: the same request
   * would be refused again. One that couldn't reach it waits for the transport, which reconnects,
   * unless it was itself such a retry.
   */
  private retryLater(): void {
    if (this.live === 0 || this.gate.closed) return;
    const wait = Math.min(MIN_RETRY_MS * 2 ** (this.failures - 1), MAX_RETRY_MS);
    this.cancelRetry = this.schedule(() => {
      this.cancelRetry = null;
      this.syncInBackground();
    }, wait);
  }

  private stopRetry(): void {
    this.cancelRetry?.();
    this.cancelRetry = null;
  }

  private async syncOnce(): Promise<void> {
    if (this.currentStatus === 'revoked') return;
    this.stopRetry(); // This sync is the next try.
    const { transport } = this;
    try {
      await this.push();
      await this.pull();
      this.failures = 0;
      this.setStatus('ok');
    } catch (error) {
      if (error instanceof NetworkError) {
        this.setStatus('offline');
        // Retrying what the device failed: the live connection may be up, so no reconnect would sync it.
        if (this.failures > 0) {
          this.failures += 1;
          this.retryLater();
        }
      } else if (error instanceof VersionError) {
        const appOutdated = error.serverVersion !== null && compareProtocol(error.appVersion, error.serverVersion) === 'app-outdated';
        this.setStatus(appOutdated ? 'app-outdated' : 'server-outdated');
      } else if (error instanceof RefusedError) {
        this.setStatus('stuck', error.code);
      } else if (error instanceof SessionError && error.code === 'session-revoked') {
        await this.wipe();
      } else if (error instanceof SessionError) {
        // Not if it's the session before the last `useTransport` that expired.
        if (this.transport === transport) this.setStatus('logged-out');
      } else if (error instanceof InvalidReplyError) {
        this.setStatus('stuck', 'invalid-reply');
      } else {
        // A failing store, or a bug: sync has stopped, so the status says so, and the error goes on.
        this.failures += 1;
        this.setStatus('stuck', 'unknown');
        this.retryLater();
        throw error;
      }
    }
  }

  private async push(): Promise<void> {
    // Operations added while pushing (including folded links) go out in a later batch.
    const sent = new Set<Id>();
    for (;;) {
      await this.foldLeftovers();
      const batch = this.nextBatch(sent);
      if (batch.length === 0) return;
      for (const op of batch) sent.add(op.id);
      const results = await this.transport.push(batch);
      for (const result of results) await this.applyResult(result);
      this.recompute();
    }
  }

  /** Unsent operations in outbox order, within the size and count limits; always at least one if any are unsent. */
  private nextBatch(sent: Set<Id>): Operation[] {
    const batch: Operation[] = [];
    let bytes = 0;
    for (const op of this.outbox) {
      if (sent.has(op.id) || this.onFoldedLink(op)) continue;
      bytes += JSON.stringify(op).length * 3;
      if (batch.length > 0 && (bytes > PUSH_MAX_ESTIMATED_BYTES || batch.length >= PUSH_MAX_OPS)) break;
      batch.push(op);
    }
    return batch;
  }

  /** Each result is stored before memory changes: when a write fails, the operation stays in the outbox and is sent again. */
  private async applyResult(result: PushResult): Promise<void> {
    const op = this.outbox.find((o) => o.id === result.id);
    if (op === undefined || this.onFoldedLink(op)) return; // Already folded with its duplicate link, or about to be.
    if (result.status === 'accepted') {
      // Confirm it now, so the state doesn't lose it until the feed echoes it back.
      const confirmed: FeedOp = { ...op, seq: result.seq, authorId: this.userId };
      await this.store.appendConfirmed([confirmed], this.cursor);
      this.confirmed.set(op.id, confirmed);
      await this.dropPending(op.id);
    } else if (result.code === 'duplicate-link' && result.existingLinkId !== undefined && op.meta?.kind === 'createLink') {
      this.folded.set(op.record.id, result.existingLinkId);
      await this.foldLeftovers();
    } else if (result.code === 'not-found' && op.meta !== null && DROPPED_IF_GONE.includes(op.meta.kind)) {
      // Already gone (deleted from another device, or by the 30-day purge), or no longer visible:
      // either way it's gone from here, as the user asked, so there's nothing to show under "couldn't sync".
      await this.dropPending(op.id);
    } else if (this.describesDevice(op)) {
      // The app wrote it by itself, and a server older than the app refuses it: nothing to tell the user.
      await this.dropPending(op.id);
    } else {
      const rejected: RejectedOp = { op, code: result.code, at: new Date(this.now()).toISOString() };
      if (result.errors !== undefined) rejected.errors = result.errors;
      const title = recordTitle(this.current, this.namedBy(op));
      if (title !== undefined) rejected.title = title;
      await this.store.putRejected(rejected);
      // Listed once, even if it was refused before and then couldn't be dropped from the outbox.
      this.refused = [...this.refused.filter((r) => r.op.id !== op.id), rejected];
      await this.dropPending(op.id);
    }
  }

  /**
   * The record whose title names a refused operation: its own, but the task of a tagging added or
   * removed, or of a subtask removed, as those may already be gone from here.
   */
  private namedBy({ record, meta }: Operation): RecordRef {
    if (meta?.kind === 'createTagging') return { type: 'task', id: meta.taskId };
    if (meta?.kind !== 'removeTagging' && meta?.kind !== 'removeSubtask') return record;
    for (const { record: made, meta: how } of this.merged()) {
      if ((how?.kind === 'createTagging' || how?.kind === 'createSubtask') && made.type === record.type && made.id === record.id) {
        return { type: 'task', id: how.taskId };
      }
    }
    return record;
  }

  /** Whether the operation records what this device is (see `deviceField`). */
  private describesDevice(op: Operation): boolean {
    return op.record.type === 'settings' && op.content?.field === deviceField(this.deviceId);
  }

  private onFoldedLink(op: Operation): boolean {
    return op.record.type === 'link' && this.folded.has(op.record.id);
  }

  /**
   * Folds what the outbox holds for folded links: all of a link's operations when it's first
   * folded or when that failed, and later edits that were storing or held meanwhile. Only one runs
   * at a time, so nothing is folded twice; what's added while it runs, it folds too.
   */
  private async foldLeftovers(): Promise<void> {
    if (this.folding) return;
    this.folding = true;
    try {
      for (;;) {
        // One whose removal is held waits until that is applied or undone, which decides what is kept of it.
        if (this.unfinishedFold !== null) {
          if (removes(this.held?.ops ?? [], this.unfinishedFold.localId)) return;
          await this.finishFold(this.unfinishedFold);
        }
        const next = this.outbox.find((op) => this.onFoldedLink(op) && !removes(this.held?.ops ?? [], op.record.id));
        const existingId = next === undefined ? undefined : this.folded.get(next.record.id);
        if (next === undefined || existingId === undefined) return;
        await this.foldLink(next.record.id, existingId);
      }
    } finally {
      this.folding = false;
    }
  }

  /**
   * Folds a local link into the server's existing one: its pending `kind` and `reason` are
   * re-issued on the existing link with their original HLCs (so newest-wins stays fair) and
   * new operation IDs, and all of the local link's operations are dropped. The first of each
   * field replaces nothing, as its author hadn't seen the existing link's value; later ones name
   * the re-issued one before them. One that names an operation no fold re-issued keeps it.
   * Nothing is re-issued from a link the user removed: theirs goes, and the existing one stays as it is.
   */
  private async foldLink(localId: Id, existingId: Id): Promise<void> {
    const local = this.outbox.filter((op) => op.record.type === 'link' && op.record.id === localId);
    const copies: Operation[] = [];
    const reissued = new Map(this.reissued);
    for (const op of removes(local, localId) ? [] : local) {
      if (op.content !== null && (op.content.field === 'kind' || op.content.field === 'reason')) {
        const id = this.newId();
        const old = op.content.replaces;
        const replaces = old === null ? null : (reissued.get(old) ?? old);
        reissued.set(op.id, id);
        copies.push({ id, action: op.action, hlc: op.hlc, record: { type: 'link', id: existingId }, meta: null, content: { ...op.content, replaces } });
      }
    }
    // The copies are stored before the originals go: a crash or a failure leaves the originals
    // pending, to be folded again with the same HLCs and values.
    const wipes = this.wipes;
    if (copies.length > 0) await this.store.putPending(copies);
    if (this.wipes === wipes) this.unfinishedFold = { localId, existingId, originals: local, copies, reissued };
  }

  /**
   * Removes a fold's originals from the store, then puts its copies in their place in memory. In
   * that order, as an original left in the store beside a copy already sent would be sent again
   * after a restart, and could bring back a link removed since. Until then the local link shows
   * and can be edited. If the user removed the link since the copies were made, they go too, first,
   * so a crash leaves the removal to be folded again.
   */
  private async finishFold(fold: NonNullable<typeof this.unfinishedFold>): Promise<void> {
    const removed = (): boolean => removes(this.outbox, fold.localId);
    const dropCopies = async (): Promise<void> => {
      for (const op of fold.copies) await this.store.removePending(op.id);
      fold.copies = [];
    };
    if (removed()) await dropCopies();
    for (const op of fold.originals) await this.store.removePending(op.id);
    if (removed()) await dropCopies();
    if (this.unfinishedFold !== fold) return; // Wiped meanwhile.
    this.unfinishedFold = null;
    this.reissued = fold.reissued;
    this.outbox = [...this.outbox.filter((op) => !fold.originals.includes(op)), ...fold.copies];
    this.recompute();
    // A removal made since is folded next, on its own, and reported then.
    if (removes(fold.originals, fold.localId)) this.onLinkKept(fold.existingId);
  }

  /** The operation's ID now: its new one if a fold re-issued it. */
  private afterFold(id: Id): Id {
    return this.reissued.get(id) ?? id;
  }

  private async pull(): Promise<void> {
    for (;;) {
      const before = this.cursor;
      const page = await this.transport.pull(this.cursor, PULL_LIMIT);
      await this.applyPage(page);
      if (!page.more || this.cursor <= before) return;
    }
  }

  /**
   * Stored unknown entries the current schemas now accept are applied like newly pulled ones and
   * removed from the store; the rest stay. The store keeps them until the apply is stored.
   */
  private async reparseUnknown(stored: JsonValue[], cursor: number): Promise<void> {
    const nowKnown: FeedEntry[] = [];
    for (const raw of stored) {
      const entry = parseFeedEntry(raw);
      if (entry === null) continue;
      if (entry.kind !== 'unknown') nowKnown.push(entry);
    }
    if (nowKnown.length === 0) return;
    nowKnown.sort((a, b) => a.id - b.id);
    await this.applyEntries(nowKnown, cursor);
    await this.store.removeUnknown(nowKnown.map((entry) => entry.id));
  }

  private applyPage(page: PullPage): Promise<void> {
    return this.applyEntries(page.entries, page.cursor);
  }

  /**
   * Applies feed entries in order. Each part is stored before it counts as known, and the cursor
   * is always the stored one: when a write fails, what wasn't stored is pulled again.
   */
  private async applyEntries(entries: (FeedEntry | UnknownEntry)[], pageCursor: number): Promise<void> {
    let fresh = new Map<Id, FeedOp>();
    let freshUnknown: JsonValue[] = [];
    /** Stores what's been read so far, up to `cursor`. */
    const storeFresh = async (cursor: number): Promise<void> => {
      // Unknown entries are stored before the cursor passes them.
      if (freshUnknown.length > 0) await this.store.putUnknown(freshUnknown, this.cursor);
      freshUnknown = [];
      await this.store.appendConfirmed([...fresh.values()], cursor);
      for (const [id, op] of fresh) this.confirmed.set(id, op);
      fresh = new Map();
      this.cursor = cursor;
    };
    let read = this.cursor;
    for (const entry of entries) {
      const upTo = Math.max(read, entry.id);
      if (entry.kind === 'unknown') {
        freshUnknown.push(entry.raw);
      } else if (entry.kind === 'op') {
        this.receive(entry.op.hlc);
        if (!this.confirmed.has(entry.op.id)) fresh.set(entry.op.id, entry.op);
      } else {
        // What came before the forget or purge first, so the store applies them in feed order.
        if (fresh.size > 0 || freshUnknown.length > 0) await storeFresh(read);
        const drop = entry.kind === 'forget' ? forgetOps : purgeOps;
        if (entry.kind === 'forget') await this.store.forget(entry.record, upTo);
        else await this.store.purge(entry.record, upTo);
        this.confirmed = new Map(drop([...this.confirmed.values()], entry.record).map((op) => [op.id, op]));
        this.cursor = upTo;
      }
      read = upTo;
    }
    await storeFresh(Math.max(read, pageCursor));
    this.recompute();
  }

  private async wipe(): Promise<void> {
    await this.store.wipe();
    this.wipes += 1;
    this.storing = [];
    this.checked = null;
    this.folded = new Map();
    this.reissued = new Map();
    this.unfinishedFold = null;
    this.confirmed = new Map();
    this.outbox = [];
    this.held = null;
    this.holding = null;
    this.undoable = [];
    this.undone = new Map();
    this.refused = [];
    this.cursor = 0;
    this.currentStatus = 'revoked';
    this.currentReason = null;
    this.recompute(); // Notifies once, for the status and the state.
  }

  // Helpers

  /**
   * Advances the clock past a received HLC. Pages are schema-checked by the transport, but one
   * malformed value must not stop sync, so a value the clock refuses is skipped.
   */
  private receive(hlc: string): void {
    try {
      this.clock.receive(hlc);
    } catch {
      // Skipped: see above.
    }
  }

  private setStatus(status: ReplicaStatus, reason: string | null = null): void {
    if (this.gate.closed) return;
    const changed = this.currentStatus !== status || this.currentReason !== reason;
    this.currentStatus = status;
    this.currentReason = reason;
    if (changed) this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        this.onError(error);
      }
    }
  }

  private canEditLink(linkId: Id): boolean {
    const link = this.latest.links.get(linkId);
    if (link === undefined) return false;
    const access = accessData(this.latest);
    return can(access, this.userId, 'edit', link.prerequisiteId) && can(access, this.userId, 'edit', link.postrequisiteId);
  }

  /**
   * Why a change to the subtask is refused, or null: `forbidden` without edit on its task (or no
   * such subtask), `invalid` when its task is in the Trash (its subtasks aren't live, as with addSubtask).
   */
  private subtaskRefusal(subtaskId: Id): { ok: false; errors: FieldError[] } | null {
    const { subtasks, trash } = this.latest;
    const subtask = subtasks.get(subtaskId) ?? trash.subtasks.get(subtaskId);
    if (subtask === undefined || !can(accessData(this.latest), this.userId, 'edit', subtask.taskId)) return forbidden('subtaskId');
    return subtasks.has(subtaskId) ? null : invalid('subtaskId');
  }

  /**
   * Why adding or removing the tag on the task is refused, or null: `forbidden` without edit on the
   * task, `invalid` when it's in the Trash (as with its subtasks), and `forbidden` for a tag that
   * doesn't exist or that the user can't see, which aren't told apart.
   */
  private taggingRefusal(taskId: Id, tagId: Id): { ok: false; errors: FieldError[] } | null {
    const access = accessData(this.latest);
    if (!can(access, this.userId, 'edit', taskId)) return forbidden('taskId');
    if (this.latest.trash.tasks.has(taskId)) return invalid('taskId');
    return canTag(access, this.userId, taskId, tagId) ? null : forbidden('tagId');
  }

  /** The task, live or trashed, as new local edits see it. */
  private taskOf(taskId: Id): Task | undefined {
    return this.latest.tasks.get(taskId) ?? this.latest.trash.tasks.get(taskId);
  }

  /** The task, if the user may edit it (else `forbidden`), it recurs and it isn't completed (else `invalid`). */
  private recurringTask(taskId: Id): Validated<Task> {
    const task = this.taskOf(taskId);
    if (task === undefined || !can(accessData(this.latest), this.userId, 'edit', taskId)) return forbidden('taskId');
    return isRecurring(task) && task.completedAt === null ? { ok: true, value: task } : invalid('taskId');
  }

  /** The task's subtasks, in display order, as new local edits see them. */
  private subtasksOf(taskId: Id): (Subtask & { createdAt: string })[] {
    return orderSubtasks([...this.latest.subtasks.values()].filter((s) => s.taskId === taskId));
  }

  private meta(record: RecordRef, meta: MetaChange): NewOperation {
    return { id: this.newId(), hlc: this.clock.tick(), record, meta, content: null };
  }

  /** A `trash` or `restore` of a task or list. */
  private trashMark(record: RecordRef, kind: 'trash' | 'restore'): NewOperation {
    return this.meta(record, { kind, replaces: this.currentWriter(record, '@trash') });
  }

  /** A change to one field. It replaces the field's current operation, or the one `basedOn` leads to. */
  private content(record: RecordRef, { field, value }: Omit<ContentChange, 'replaces'>, { basedOn }: EditOptions = {}): NewOperation {
    const base = basedOn?.[field];
    const replaces = base === undefined ? this.currentWriter(record, field) : this.lastSaveFrom(base, record, field);
    return { id: this.newId(), hlc: this.clock.tick(), record, meta: null, content: { field, value, replaces } };
  }

  /** One chain as new local edits see it: with edits still being stored, and without those being undone. */
  private editable(record: RecordRef, field: string): Operation[] {
    return [...chainIn(this.merged(), record, field), ...chainIn(this.storing, record, field)].filter((op) => !this.undone.has(op.id));
  }

  /** As `writer`, for a new local edit (see `editable`). */
  private currentWriter(record: RecordRef, field: string): Id | null {
    return latestOf(this.editable(record, field))?.id ?? null;
  }

  /**
   * The last save of an editor that started from `base`: this device's edits that replaced `base`,
   * one after another, to the last; or `base` itself if there are none.
   */
  private lastSaveFrom(base: Id | null, record: RecordRef, field: string): Id | null {
    let last = base;
    while (last !== null && this.undone.has(last)) last = this.undone.get(last) ?? null;
    if (last !== null) last = this.afterFold(last);
    // An edit's clock is later than that of the one it replaced, so one pass follows them all.
    const own = this.editable(record, field).filter((op) => deviceOf(op.hlc) === this.deviceId).sort(byHlc);
    // A held save may still name an operation by its ID from before a fold.
    for (const op of own) {
      const replaced = replacesOf(op) ?? null;
      if ((replaced === null ? null : this.afterFold(replaced)) === last) last = op.id;
    }
    return last;
  }

  /**
   * Stores new local operations together, so none is kept without the others, and only then
   * applies them: an edit that has been shown is never lost to a crash or a reload. With an
   * action they join that action's held group; a group held for another action, or any edit
   * with none, applies the held group first, so nothing reaches the server ahead of it. The
   * operations carry that action, or a new one they share.
   */
  private async emit(edits: NewOperation[], options: EditOptions = {}): Promise<void> {
    const action = options.action ?? null;
    const stamp = action ?? this.newAction();
    const ops = edits.map((op): Operation => ({ ...op, action: stamp }));
    // While anything is held or queued, writes go through the queue, after what's ahead of them.
    const queue = action !== null || this.holding !== null || this.queued > 0;
    const releaseFirst = this.holding !== null && this.holding !== action;
    if (this.holding !== action) this.undoable = [];
    if (action !== null) this.undoable.push(...ops);
    this.holding = action;
    // Checks of later edits see these operations at once, and their writes start at once, in
    // order, so an edit made just before the page goes away still reaches storage.
    const checkedAgainst = [...this.storing];
    const wipes = this.wipes;
    this.storing.push(...ops);
    this.checked = null;
    // The writes are made now, back to back, even behind queued steps: the store applies writes
    // in the order they're made, so the group is released before this edit lands after it, and
    // nothing waits on a reply first. Only showing them waits for the steps ahead.
    const released = releaseFirst ? this.started(this.store.releaseHeld()) : null;
    const written = this.started(action === null ? this.store.putPending(ops) : this.store.putHeld(action, ops));
    const run = async (): Promise<void> => {
      try {
        try {
          if (released !== null) await this.release(released);
          await written;
        } catch (error) {
          for (const op of ops) this.failedWrites.set(op, error);
          // Nothing of this action is held after all, unless earlier edits of it were stored.
          if (action !== null && this.holding === action && this.held?.action !== action) this.holding = null;
          // If applying the held group failed but this edit's own write landed, take it back out:
          // it's reported as failed, so it mustn't sync later, out of order.
          if (await written.then(() => true, () => false)) {
            for (const op of ops) await this.store.removePending(op.id);
          }
          throw error;
        }
        // An edit checked against one whose write failed may depend on it (a title for a task that
        // was never stored), so it fails too, and is taken back out of storage.
        const failed = checkedAgainst.find((op) => this.failedWrites.has(op));
        if (failed !== undefined) {
          const error = this.failedWrites.get(failed);
          for (const op of ops) this.failedWrites.set(op, error);
          for (const op of ops) await this.store.removePending(op.id);
          throw error;
        }
      } finally {
        this.storing = this.storing.filter((op) => !ops.includes(op));
        this.checked = null;
        if (this.storing.length === 0) this.failedWrites.clear();
      }
      if (this.wipes !== wipes) return; // Wiped while storing: the store no longer holds it.
      if (action === null) {
        await this.addToOutbox(ops);
      } else {
        this.held = { action, ops: this.held?.action === action ? [...this.held.ops, ...ops] : ops };
      }
      this.recompute();
      if (action === null) this.pushIfLive();
    };
    if (queue) return this.enqueue(run);
    return run();
  }

  /** Runs `step` once every step queued before it has finished, failed or not. */
  private enqueue(step: () => Promise<void>): Promise<void> {
    this.queued += 1;
    const run = this.queue.then(step).finally(() => {
      this.queued -= 1;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * A store write made now and awaited later, in a queued step: until then a failure isn't
   * reported as unhandled. Awaiting the returned promise still throws it.
   */
  private started(write: Promise<void>): Promise<void> {
    write.catch(() => undefined);
    return write;
  }

  /**
   * Moves the held group to the outbox once `released`, the store's `releaseHeld` already made,
   * has landed. Returns whether there was one. The state shows the same operations either way,
   * so it isn't recomputed here.
   */
  private async release(released: Promise<void>): Promise<boolean> {
    const wipes = this.wipes;
    await released;
    const group = this.held;
    if (group === null || this.wipes !== wipes) return false;
    this.held = null;
    await this.addToOutbox(group.ops);
    this.pushIfLive();
    return true;
  }

  private async addToOutbox(ops: Operation[]): Promise<void> {
    this.outbox.push(...ops);
    // A link folded while this edit was storing (or held): fold the edit into the server's link too.
    // These operations are stored either way, so a fold that fails is left for the next push, which
    // tries again and reports the error.
    await this.foldLeftovers().catch(() => undefined);
  }

  private pushIfLive(): void {
    // Once the session has ended, nothing is sent until the app logs in again: the session the
    // transport would use may by then be another user's.
    if (this.live > 0 && this.currentStatus !== 'logged-out') this.syncInBackground();
  }

  private async dropPending(id: Id): Promise<void> {
    await this.store.removePending(id);
    this.outbox = this.outbox.filter((op) => op.id !== id);
  }

  /** Confirmed operations, plus pending ones not yet confirmed and held ones, authored by this user. */
  private *merged(): Iterable<FeedOp | (Operation & { authorId: Id })> {
    yield* this.confirmed.values();
    for (const op of this.outbox) {
      if (!this.confirmed.has(op.id)) yield { ...op, authorId: this.userId };
    }
    for (const op of this.held?.ops ?? []) yield { ...op, authorId: this.userId };
  }

  private recompute(): void {
    this.current = this.materialize([]);
    this.checked = null;
    this.notify();
  }

  /** The state from confirmed, pending and held operations, plus `extra` local ones; only those that `counts`. */
  private materialize(extra: Operation[], counts: (op: Operation) => boolean = () => true): DeviceState {
    const ops = [...this.merged(), ...extra.map((op) => ({ ...op, authorId: this.userId }))].filter(counts);
    // Settings are private to their user: a settings operation on any other ID is ignored.
    return materialize(ops.filter((op) => op.record.type !== 'settings' || op.record.id === this.userId));
  }

  /** The state new local edits are checked against: the shown one, plus edits being stored. */
  private get latest(): DeviceState {
    if (this.storing.length === 0) return this.current;
    this.checked ??= this.materialize(this.storing);
    return this.checked;
  }
}
