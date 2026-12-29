import type { Id } from '@tdl/domain';
import type { ActionId, EditOptions, Replica } from '@tdl/sync';
import { z } from 'zod';
import type { KeyValue } from './platform.ts';
import { ApiError, roleSchema, targetSchema, type ServerApi, type ShareRole, type ShareTarget } from './server-api.ts';

/** A notice's text, as an i18n key and its parameters; the UI translates it. */
export interface NoticeText {
  key: string;
  params?: Record<string, string>;
  /** The i18n key of a sentence shown after the text. */
  more?: string;
}

/** A sharing change, made on the server once its notice is gone. */
export type HeldRequest =
  | { kind: 'invite'; target: ShareTarget; username: string; role: ShareRole }
  // Removing a collaborator, and leaving (the slice leaves by removing the user's own grants).
  | { kind: 'removeGrants'; grantIds: Id[] };

/** The one action held while its Undo notice shows: a replica's held edits, or a sharing request. */
export type Held = { kind: 'edit'; action: ActionId; notice: NoticeText } | { kind: 'request'; request: HeldRequest; notice: NoticeText };

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface UndoControllerOptions {
  replica: Replica;
  /** The server API with the current session. */
  server: () => ServerApi;
  keyValue: KeyValue;
  /** How long a notice shows, read each time one is shown. */
  durationMs: () => number;
  /** Receives a held request that failed when made, and failures to apply or store. */
  onError: (error: unknown) => void;
  timers?: Timers;
}

/**
 * The KeyValue key of the requests not yet made, oldest first (null when none): the held one,
 * and any kept for after logging in again. Each stays until it's made or undone.
 */
const REQUEST_KEY = 'undo.request';

const heldRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('invite'), target: targetSchema, username: z.string(), role: roleSchema }),
  z.object({ kind: z.literal('removeGrants'), grantIds: z.array(z.uuid()) }),
]);
const storedSchema = z.array(heldRequestSchema);

const same = (a: HeldRequest, b: HeldRequest): boolean => JSON.stringify(a) === JSON.stringify(b);

/** `list` without the first request equal to `request`. */
function without(list: HeldRequest[], request: HeldRequest): HeldRequest[] {
  const index = list.findIndex((r) => same(r, request));
  return index === -1 ? list : [...list.slice(0, index), ...list.slice(index + 1)];
}

const defaultTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

/** A session that has expired: the request waits until the user logs in again (`resume`). */
const sessionEnded = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

/** A grant that's already gone, e.g. removed by an earlier, interrupted try of the same request. */
const alreadyGone = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

/**
 * Undo that holds each change until its notice is gone (see the Undo spec). It owns the single
 * held action, whether the replica's held edits or a sharing request, and its timer; the UI shows
 * `held()`'s notice and calls `undo`, or lets it expire. A new action applies the held one first.
 */
export class UndoController {
  private readonly replica: Replica;
  private readonly server: () => ServerApi;
  private readonly keyValue: KeyValue;
  private readonly durationMs: () => number;
  private readonly onError: (error: unknown) => void;
  private readonly timers: Timers;

  private current: Held | null = null;
  private timer: unknown = null;
  /** Counts the actions held, so a timer knows its own, whose `Held` `amend` may have replaced. */
  private holds = 0;
  private readonly listeners = new Set<() => void>();
  /** Settles when the requests being made, if any, have been made (or have failed or been kept). */
  private making: Promise<unknown> = Promise.resolve();
  /** Settles when the stored list's pending changes are written; they're made one at a time. */
  private writes: Promise<void> = Promise.resolve();
  /** Set once the session is revoked: the device's data is gone, so nothing more is made. */
  private revoked = false;

  constructor(options: UndoControllerOptions) {
    this.replica = options.replica;
    this.server = options.server;
    this.keyValue = options.keyValue;
    this.durationMs = options.durationMs;
    this.onError = options.onError;
    this.timers = options.timers ?? defaultTimers;
    this.replica.onChange(() => {
      if (this.replica.status() === 'revoked') this.drop();
      // An edit made without Undo (e.g. a setting) applied the held edits first: their notice goes.
      else if (this.current?.kind === 'edit' && this.replica.heldAction() !== this.current.action) this.clear();
    });
  }

  held(): Held | null {
    return this.current;
  }

  /** Calls `listener` after `held()` changes. Returns a function that unsubscribes. */
  onChange(listener: () => void): () => void {
    const entry = (): void => {
      listener();
    };
    this.listeners.add(entry);
    return () => {
      this.listeners.delete(entry);
    };
  }

  /**
   * Runs one action's edits; holds them with `notice` if they produced any. If `run` throws (e.g.
   * the device's storage is full), those already made are taken back, so trying again repeats none.
   * They stay if another edit started before the failure was known, because that applied them.
   */
  async edit<T>(notice: NoticeText, run: (options: EditOptions) => Promise<T>): Promise<T> {
    // A held request is made without waiting for the server; held edits are applied by the
    // replica ahead of this action's, so nothing reaches the server before them.
    void this.release();
    const action = this.replica.newAction();
    let result: T;
    try {
      result = await run({ action });
    } catch (error) {
      await this.replica.undoHeld(action).catch(this.onError);
      throw error;
    }
    if (this.replica.heldAction() === action) this.hold({ kind: 'edit', action, notice });
    return result;
  }

  /** Holds a sharing request, stored before it's shown. */
  async request(request: HeldRequest, notice: NoticeText): Promise<void> {
    await this.release();
    // Added beside any kept for after logging in again, so none is lost.
    await this.update((list) => [...list, request]);
    if (this.revoked) return;
    this.hold({ kind: 'request', request, notice });
  }

  /**
   * Replaces the notice of the edit held as `action`, which still goes when it would have. Does
   * nothing if that action is no longer held.
   */
  amend(action: Id, notice: NoticeText): void {
    if (this.current?.kind !== 'edit' || this.current.action !== action) return;
    // A new object, as the UI compares by identity.
    this.current = { ...this.current, notice };
    this.notify();
  }

  /** Cancels the held action: held edits are dropped, a held request is never made. */
  async undo(): Promise<void> {
    const held = this.current;
    if (held === null) return;
    this.clear();
    if (held.kind === 'edit') await this.replica.undoHeld();
    else await this.update((list) => without(list, held.request));
  }

  /** Applies the held action at once, as when its notice goes. */
  async apply(): Promise<void> {
    await this.release();
  }

  /**
   * On start, and after logging in again: makes the stored requests left from the last run or
   * kept while the session had ended, oldest first. The held one is made when its notice goes.
   */
  async resume(): Promise<void> {
    await this.making;
    await this.writes;
    const held = this.current?.kind === 'request' ? this.current.request : null;
    const stored = await this.stored();
    // A value that can't be read is cleared.
    if (stored.length === 0 && (await this.keyValue.get(REQUEST_KEY)) !== null) await this.update(() => []);
    for (const request of stored) {
      if (this.revoked) return;
      if (held !== null && same(request, held)) continue;
      // Still logged out: the rest wait too.
      if ((await this.make(request)) === 'kept') return;
    }
  }

  // Helpers

  private hold(held: Held): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.current = held;
    this.holds += 1;
    const hold = this.holds;
    this.timer = this.timers.set(() => {
      if (this.holds === hold) void this.release();
    }, this.durationMs());
    this.notify();
  }

  /** Takes the held action off its notice and applies it. Failures go to `onError`. */
  private async release(): Promise<void> {
    const held = this.current;
    if (held === null) return;
    this.clear();
    if (held.kind === 'edit') await this.replica.applyHeld().catch(this.onError);
    else await this.make(held.request);
  }

  /**
   * Makes a stored request, then forgets it. Under an expired session it stays stored (`kept`), and
   * `resume` makes it once logged in again; any other failure is reported, and it's dropped.
   */
  private make(request: HeldRequest): Promise<'done' | 'kept'> {
    const run = async (): Promise<'done' | 'kept'> => {
      try {
        if (request.kind === 'invite') {
          await this.server().invite(request.target, request.username, request.role);
        } else {
          for (const id of request.grantIds) {
            // Asked each time: once the user logs out, the next would go out in someone else's session.
            await this.server().removeGrant(id).catch((error: unknown) => {
              if (!alreadyGone(error)) throw error;
            });
          }
        }
      } catch (error) {
        if (sessionEnded(error)) return 'kept';
        this.onError(error);
      }
      if (!this.revoked) await this.update((list) => without(list, request)).catch(this.onError);
      return 'done';
    };
    const making = this.making.then(run);
    this.making = making;
    return making;
  }

  /** The stored requests, oldest first; a value that can't be read counts as none. */
  private async stored(): Promise<HeldRequest[]> {
    const parsed = storedSchema.safeParse(await this.keyValue.get(REQUEST_KEY));
    return parsed.success ? parsed.data : [];
  }

  /** Changes the stored requests, one change at a time. */
  private update(change: (list: HeldRequest[]) => HeldRequest[]): Promise<void> {
    const write = this.writes.then(async () => {
      const list = change(await this.stored());
      await this.keyValue.set(REQUEST_KEY, list.length === 0 ? null : list);
    });
    this.writes = write.catch(() => undefined);
    return write;
  }

  /** Forgets the held action without applying it: the device's data has been wiped. */
  private drop(): void {
    this.revoked = true;
    if (this.current !== null) this.clear();
  }

  private clear(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    this.current = null;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
