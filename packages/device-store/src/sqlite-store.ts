import {
  forgetOps,
  purgeOps,
  type ActionId,
  type FeedOp,
  type HeldGroup,
  type JsonValue,
  type Operation,
  type RecordRef,
  type RejectedOp,
  type ReplicaStore,
  type StoredReplica,
} from '@tdl/sync';
import { asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { notDeviceKey } from './key-value.ts';
import { confirmedOps, keyValue, pendingOps, rejectedOps, replica, unknownEntries } from './schema.ts';

type Query = BatchItem<'sqlite'>;

const rowid = sql`rowid`;

/** A feed entry's integer `id`, which every entry has (see `StoredReplica.unknown`). */
function entryId(entry: JsonValue): number {
  const id = typeof entry === 'object' && entry !== null && !Array.isArray(entry) ? entry.id : undefined;
  if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error('unknown-entry-without-id');
  return id;
}

/** The ReplicaStore every device uses, over its own SQLite database. */
export class SqliteReplicaStore implements ReplicaStore {
  private readonly db: SqliteRemoteDatabase;
  /**
   * Whether the replica row is known to exist, so writes skip checking it. Every write to the
   * database goes through this object, so `init` and `wipe` keep it right.
   */
  private initialized = false;

  constructor(db: SqliteRemoteDatabase) {
    this.db = db;
  }

  /** Runs the queries in one transaction. */
  private async batch(queries: Query[]): Promise<void> {
    const [first, ...rest] = queries;
    if (first !== undefined) await this.db.batch([first, ...rest]);
  }

  /**
   * Runs one write's queries in one transaction. Every write takes this same path to the
   * database, without awaiting anything first once the store is known to be initialized, so
   * writes made back to back reach it in the order they were made (see `ReplicaStore`).
   */
  private write(queries: Query[]): Promise<void> {
    if (this.initialized) return this.batch(queries);
    return this.requireInitialized().then(() => this.batch(queries));
  }

  private async requireInitialized(): Promise<void> {
    if (this.initialized) return;
    const row = await this.db.select({ userId: replica.userId }).from(replica).get();
    if (row === undefined) throw new Error('store-not-initialized');
    this.initialized = true;
  }

  private setCursor(cursor: number): Query {
    return this.db.update(replica).set({ cursor });
  }

  async load(): Promise<StoredReplica | null> {
    const [rows, confirmed, pending, rejected, unknown] = await this.db.batch([
      this.db.select().from(replica),
      this.db.select({ op: confirmedOps.op }).from(confirmedOps).orderBy(asc(rowid)),
      this.db.select({ op: pendingOps.op, heldAction: pendingOps.heldAction }).from(pendingOps).orderBy(asc(pendingOps.position)),
      this.db.select({ rejected: rejectedOps.rejected }).from(rejectedOps).orderBy(asc(rowid)),
      this.db.select({ raw: unknownEntries.raw }).from(unknownEntries).orderBy(asc(unknownEntries.feedId)),
    ]);
    const row = rows[0];
    if (row === undefined) return null;
    // The replica row is there, so writes needn't check for it first.
    this.initialized = true;
    let held: HeldGroup | null = null;
    for (const r of pending) {
      if (r.heldAction === null) continue;
      held ??= { action: r.heldAction, ops: [] };
      held.ops.push(JSON.parse(r.op) as Operation);
    }
    return {
      userId: row.userId,
      deviceId: row.deviceId,
      cursor: row.cursor,
      confirmed: confirmed.map((r) => JSON.parse(r.op) as FeedOp),
      pending: pending.filter((r) => r.heldAction === null).map((r) => JSON.parse(r.op) as Operation),
      rejected: rejected.map((r) => JSON.parse(r.rejected) as RejectedOp),
      unknown: unknown.map((r) => JSON.parse(r.raw) as JsonValue),
      held,
    };
  }

  async init(userId: string, deviceId: string): Promise<void> {
    this.initialized = false;
    await this.batch([...this.clearReplica(), this.db.insert(replica).values({ userId, deviceId, cursor: 0 })]);
    this.initialized = true;
  }

  appendConfirmed(ops: FeedOp[], cursor: number): Promise<void> {
    return this.write([
      ...ops.map((op) => this.db.insert(confirmedOps).values({ id: op.id, op: JSON.stringify(op) }).onConflictDoNothing()),
      this.setCursor(cursor),
    ]);
  }

  forget(record: RecordRef, cursor: number): Promise<void> {
    return this.dropConfirmed((stored) => forgetOps(stored, record), cursor);
  }

  purge(record: RecordRef, cursor: number): Promise<void> {
    return this.dropConfirmed((stored) => purgeOps(stored, record), cursor);
  }

  /** Deletes the confirmed operations `keep` leaves out, and sets the cursor. */
  private async dropConfirmed(keep: (stored: FeedOp[]) => FeedOp[], cursor: number): Promise<void> {
    await this.requireInitialized();
    const stored = (await this.db.select({ op: confirmedOps.op }).from(confirmedOps)).map((r) => JSON.parse(r.op) as FeedOp);
    const kept = new Set(keep(stored).map((op) => op.id));
    const dropped = stored.filter((op) => !kept.has(op.id)).map((op) => op.id);
    await this.batch([
      ...dropped.map((id) => this.db.delete(confirmedOps).where(eq(confirmedOps.id, id))),
      this.setCursor(cursor),
    ]);
  }

  putUnknown(entries: JsonValue[], cursor: number): Promise<void> {
    return this.write([
      ...entries.map((raw) => this.db.insert(unknownEntries).values({ feedId: entryId(raw), raw: JSON.stringify(raw) }).onConflictDoNothing()),
      this.setCursor(cursor),
    ]);
  }

  removeUnknown(ids: number[]): Promise<void> {
    return this.write(ids.length === 0 ? [] : [this.db.delete(unknownEntries).where(inArray(unknownEntries.feedId, ids))]);
  }

  putPending(ops: Operation[]): Promise<void> {
    return this.write(ops.map((op) => this.db.insert(pendingOps).values({ id: op.id, op: JSON.stringify(op) })));
  }

  removePending(id: string): Promise<void> {
    return this.write([this.db.delete(pendingOps).where(eq(pendingOps.id, id))]);
  }

  putHeld(action: ActionId, ops: Operation[]): Promise<void> {
    return this.write(ops.map((op) => this.db.insert(pendingOps).values({ id: op.id, op: JSON.stringify(op), heldAction: action })));
  }

  releaseHeld(): Promise<void> {
    // Pending operations made while the group was held come after it in `position`, so the
    // released ones move past every row, keeping their own order. They shift by just enough for
    // the first to land after the last row, so positions grow with the rows written, not double.
    return this.write([
      this.db
        .update(pendingOps)
        .set({
          position: sql`${pendingOps.position} + (SELECT max(${pendingOps.position}) FROM ${pendingOps}) - (SELECT min(${pendingOps.position}) FROM ${pendingOps} WHERE ${isNotNull(pendingOps.heldAction)}) + 1`,
          heldAction: null,
        })
        .where(isNotNull(pendingOps.heldAction)),
    ]);
  }

  dropHeld(): Promise<void> {
    return this.write([this.db.delete(pendingOps).where(isNotNull(pendingOps.heldAction))]);
  }

  putRejected(rejected: RejectedOp): Promise<void> {
    return this.write([
      this.db
        .insert(rejectedOps)
        .values({ opId: rejected.op.id, rejected: JSON.stringify(rejected) })
        .onConflictDoUpdate({ target: rejectedOps.opId, set: { rejected: JSON.stringify(rejected) } }),
    ]);
  }

  removeRejected(id: string): Promise<void> {
    return this.write([this.db.delete(rejectedOps).where(eq(rejectedOps.opId, id))]);
  }

  /** Deletes the replica and the key-value store, except the device's own values (see `DEVICE_KEY_PREFIX`). */
  async wipe(): Promise<void> {
    this.initialized = false;
    await this.batch([...this.clearReplica(), this.db.delete(keyValue).where(notDeviceKey)]);
  }

  private clearReplica(): Query[] {
    return [replica, confirmedOps, pendingOps, rejectedOps, unknownEntries].map((table) => this.db.delete(table));
  }
}
