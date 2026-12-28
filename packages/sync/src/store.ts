import type { FieldError, Id } from '@tdl/domain';
import type { FeedEntry, JsonValue, Operation, PushResult, RecordRef } from './operations.ts';

/** A confirmed operation, as it came from the feed. */
export type FeedOp = Extract<FeedEntry, { kind: 'op' }>['op'];

/** An operation the server refused, kept for the "couldn't sync" view. `at` is an ISO instant. */
export interface RejectedOp {
  op: Operation;
  code: Extract<PushResult, { status: 'rejected' }>['code'];
  errors?: FieldError[];
  at: string;
  /** The title of the record the change was to, as the device last knew it, so it can still be named once access to it is gone. */
  title?: string;
}

/** Identifies one user action, whose edits are held together until applied or undone. */
export type ActionId = Id;

/** The operations of one user action, kept on the device and never pushed until applied. In the order they were made. */
export interface HeldGroup {
  action: ActionId;
  ops: Operation[];
}

export interface StoredReplica {
  userId: Id;
  deviceId: string;
  /** The last feed ID applied. */
  cursor: number;
  confirmed: FeedOp[];
  /** In the order they were made. */
  pending: Operation[];
  rejected: RejectedOp[];
  /** Feed entries this version didn't understand, as they came (each has an integer `id`), kept until an app that knows them applies them. */
  unknown: JsonValue[];
  /** The held group, if one was stored and neither applied nor undone. */
  held: HeldGroup | null;
}

/**
 * Starts the keys of values that are the device's own rather than its user's, such as a note that
 * a logout is owed. They outlive deleting the user's data, so they never hold any.
 */
export const DEVICE_KEY_PREFIX = 'device:';

/**
 * Durable storage for one device's replica. Platforms implement it over their own storage.
 * Writes take effect in the order they are called, even when one is called before an earlier
 * one has finished: the replica makes an edit's writes at once, without waiting for replies.
 */
export interface ReplicaStore {
  /** The stored replica, or null if there is none (never initialized, or wiped). */
  load(): Promise<StoredReplica | null>;
  /** Starts an empty replica for this user and device, replacing anything stored. */
  init(userId: Id, deviceId: string): Promise<void>;
  /** Adds operations not already stored (by ID), and sets the cursor. */
  appendConfirmed(ops: FeedOp[], cursor: number): Promise<void>;
  /** Drops the record's confirmed operations (see `forgetOps`), and sets the cursor. */
  forget(record: RecordRef, cursor: number): Promise<void>;
  /** Drops the record's confirmed operations as permanent deletion does (see `purgeOps`), and sets the cursor. */
  purge(record: RecordRef, cursor: number): Promise<void>;
  /** Adds feed entries not already stored (by their `id`), and sets the cursor. */
  putUnknown(entries: JsonValue[], cursor: number): Promise<void>;
  /** Removes stored unknown entries by feed entry ID. */
  removeUnknown(ids: number[]): Promise<void>;
  /**
   * Appends pending operations, in order, all or none: the operations of one edit (e.g. a new
   * task and its title) are stored together, so a crash or reload never keeps only some of them.
   */
  putPending(ops: Operation[]): Promise<void>;
  /** Removes a pending or held operation. */
  removePending(id: Id): Promise<void>;
  /**
   * Appends operations to the held group, in order, all or none, as `putPending` does. The caller
   * keeps one action held at a time: it releases or drops the group before holding another.
   */
  putHeld(action: ActionId, ops: Operation[]): Promise<void>;
  /** Makes the held operations pending, in order, after those already pending. */
  releaseHeld(): Promise<void>;
  /** Deletes the held operations. */
  dropHeld(): Promise<void>;
  /** Keeps a rejected operation, in place of one already kept with its operation ID. */
  putRejected(rejected: RejectedOp): Promise<void>;
  /** Removes a rejected operation by its operation ID. */
  removeRejected(id: Id): Promise<void>;
  /**
   * Deletes everything, so `load` returns null. A store that also holds the app's small values
   * deletes them too, except those whose key starts with `DEVICE_KEY_PREFIX`.
   */
  wipe(): Promise<void>;
}

/**
 * The operations left after forgetting a record: its own operations go, and for a task, so do
 * the operations of every link whose createLink names it, every subtask whose createSubtask names it
 * and every tagging whose createTagging names it. The tags of those taggings stay.
 */
export function forgetOps<T extends Operation>(ops: readonly T[], record: RecordRef): T[] {
  const links = new Set<Id>();
  const subtasks = new Set<Id>();
  const taggings = new Set<Id>();
  if (record.type === 'task') {
    for (const op of ops) {
      const meta = op.meta;
      if (meta?.kind === 'createLink' && (meta.prerequisiteId === record.id || meta.postrequisiteId === record.id)) {
        links.add(op.record.id);
      } else if (meta?.kind === 'createSubtask' && meta.taskId === record.id) {
        subtasks.add(op.record.id);
      } else if (meta?.kind === 'createTagging' && meta.taskId === record.id) {
        taggings.add(op.record.id);
      }
    }
  }
  return ops.filter(
    (op) =>
      !(op.record.type === record.type && op.record.id === record.id) &&
      !(op.record.type === 'link' && links.has(op.record.id)) &&
      !(op.record.type === 'subtask' && subtasks.has(op.record.id)) &&
      !(op.record.type === 'tagging' && taggings.has(op.record.id)),
  );
}

/**
 * The operations left after permanently deleting a record: its own operations go, and for a task,
 * so do those of its subtasks and taggings, as in `forgetOps`. Unlike there, a link's
 * operations stay while its other end is still here: that task keeps them in its history. Once
 * neither end is left (the other was purged earlier, e.g. the tasks of one list, which the server
 * purges one by one), they go too. A list's own purge drops only the list's operations.
 */
export function purgeOps<T extends Operation>(ops: readonly T[], record: RecordRef): T[] {
  const subtasks = new Set<Id>();
  const taggings = new Set<Id>();
  const links = new Set<Id>();
  if (record.type === 'task') {
    const tasks = new Set<Id>();
    for (const op of ops) {
      if (op.meta?.kind === 'createTask' && op.record.id !== record.id) tasks.add(op.record.id);
    }
    for (const op of ops) {
      const meta = op.meta;
      if (meta?.kind === 'createSubtask' && meta.taskId === record.id) {
        subtasks.add(op.record.id);
      } else if (meta?.kind === 'createTagging' && meta.taskId === record.id) {
        taggings.add(op.record.id);
      } else if (meta?.kind === 'createLink' && (meta.prerequisiteId === record.id || meta.postrequisiteId === record.id)) {
        const otherEnd = meta.prerequisiteId === record.id ? meta.postrequisiteId : meta.prerequisiteId;
        if (!tasks.has(otherEnd)) links.add(op.record.id);
      }
    }
  }
  return ops.filter(
    (op) =>
      !(op.record.type === record.type && op.record.id === record.id) &&
      !(op.record.type === 'subtask' && subtasks.has(op.record.id)) &&
      !(op.record.type === 'tagging' && taggings.has(op.record.id)) &&
      !(op.record.type === 'link' && links.has(op.record.id)),
  );
}

const entryId = (entry: JsonValue): JsonValue | undefined => (typeof entry === 'object' && entry !== null && !Array.isArray(entry) ? entry.id : undefined);

const copy = (data: StoredReplica): StoredReplica => ({
  ...data,
  confirmed: [...data.confirmed],
  pending: [...data.pending],
  rejected: [...data.rejected],
  unknown: [...data.unknown],
  held: data.held === null ? null : { action: data.held.action, ops: [...data.held.ops] },
});

/** A ReplicaStore in memory, for tests and headless use. */
export class MemoryStore implements ReplicaStore {
  private data: StoredReplica | null = null;

  private get stored(): StoredReplica {
    if (this.data === null) throw new Error('store-not-initialized');
    return this.data;
  }

  load(): Promise<StoredReplica | null> {
    return Promise.resolve(this.data === null ? null : copy(this.data));
  }

  init(userId: Id, deviceId: string): Promise<void> {
    this.data = { userId, deviceId, cursor: 0, confirmed: [], pending: [], rejected: [], unknown: [], held: null };
    return Promise.resolve();
  }

  appendConfirmed(ops: FeedOp[], cursor: number): Promise<void> {
    const data = this.stored;
    const known = new Set(data.confirmed.map((op) => op.id));
    for (const op of ops) {
      if (!known.has(op.id)) {
        known.add(op.id);
        data.confirmed.push(op);
      }
    }
    data.cursor = cursor;
    return Promise.resolve();
  }

  forget(record: RecordRef, cursor: number): Promise<void> {
    const data = this.stored;
    data.confirmed = forgetOps(data.confirmed, record);
    data.cursor = cursor;
    return Promise.resolve();
  }

  purge(record: RecordRef, cursor: number): Promise<void> {
    const data = this.stored;
    data.confirmed = purgeOps(data.confirmed, record);
    data.cursor = cursor;
    return Promise.resolve();
  }

  putUnknown(entries: JsonValue[], cursor: number): Promise<void> {
    const data = this.stored;
    const known = new Set(data.unknown.map(entryId));
    for (const entry of entries) {
      if (!known.has(entryId(entry))) {
        known.add(entryId(entry));
        data.unknown.push(entry);
      }
    }
    data.cursor = cursor;
    return Promise.resolve();
  }

  removeUnknown(ids: number[]): Promise<void> {
    const data = this.stored;
    const drop = new Set<JsonValue | undefined>(ids);
    data.unknown = data.unknown.filter((entry) => !drop.has(entryId(entry)));
    return Promise.resolve();
  }

  putPending(ops: Operation[]): Promise<void> {
    const data = this.stored;
    if (this.hasDuplicate(ops)) return Promise.reject(new Error('duplicate-operation-id'));
    data.pending.push(...ops);
    return Promise.resolve();
  }

  removePending(id: Id): Promise<void> {
    const data = this.stored;
    data.pending = data.pending.filter((op) => op.id !== id);
    if (data.held !== null) {
      const ops = data.held.ops.filter((op) => op.id !== id);
      data.held = ops.length === 0 ? null : { action: data.held.action, ops };
    }
    return Promise.resolve();
  }

  putHeld(action: ActionId, ops: Operation[]): Promise<void> {
    const data = this.stored;
    if (this.hasDuplicate(ops)) return Promise.reject(new Error('duplicate-operation-id'));
    if (ops.length > 0) data.held = { action, ops: [...(data.held?.ops ?? []), ...ops] };
    return Promise.resolve();
  }

  releaseHeld(): Promise<void> {
    const data = this.stored;
    if (data.held !== null) data.pending.push(...data.held.ops);
    data.held = null;
    return Promise.resolve();
  }

  dropHeld(): Promise<void> {
    this.stored.held = null;
    return Promise.resolve();
  }

  /** All or none: a batch with an ID already stored, pending or held (or repeated in it), is rejected whole. */
  private hasDuplicate(ops: Operation[]): boolean {
    const data = this.stored;
    const seen = new Set([...data.pending, ...(data.held?.ops ?? [])].map((op) => op.id));
    for (const op of ops) {
      if (seen.has(op.id)) return true;
      seen.add(op.id);
    }
    return false;
  }

  putRejected(rejected: RejectedOp): Promise<void> {
    const data = this.stored;
    const index = data.rejected.findIndex((r) => r.op.id === rejected.op.id);
    if (index === -1) data.rejected.push(rejected);
    else data.rejected[index] = rejected;
    return Promise.resolve();
  }

  removeRejected(id: Id): Promise<void> {
    const data = this.stored;
    data.rejected = data.rejected.filter((r) => r.op.id !== id);
    return Promise.resolve();
  }

  wipe(): Promise<void> {
    this.data = null;
    return Promise.resolve();
  }
}
