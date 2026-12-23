import type { Id } from '@tdl/domain';
import type { ActionId, EditOptions, Replica } from '@tdl/sync';
import { z } from 'zod';
import type { KeyValue } from './platform.ts';
import { ApiError, roleSchema, targetSchema, type ServerApi, type ShareRole, type ShareTarget } from './server-api.ts';

/** A notice's text, as an i18n key and its parameters; the UI translates it. */
export interface NoticeText {
  key: string;
  params?: Record<string, string>;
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

/** The KeyValue key of the held request, kept until it's made or undone (null when none). */
const REQUEST_KEY = 'undo.request';

const heldRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('invite'), target: targetSchema, username: z.string(), role: roleSchema }),
  z.object({ kind: z.literal('removeGrants'), grantIds: z.array(z.uuid()) }),
]);

const defaultTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

/** A session that has expired: the request waits until the user logs in again (`resume`). */
const sessionEnded = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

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
  private readonly listeners = new Set<() => void>();
  /** Settles when the request being made, if any, has been made (or has failed). */
  private making: Promise<void> = Promise.resolve();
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

  /** Runs one action's edits; holds them with `notice` if they produced any. */
  async edit<T>(notice: NoticeText, run: (options: EditOptions) => Promise<T>): Promise<T> {
    // A held request is made without waiting for the server; held edits are applied by the
    // replica ahead of this action's, so nothing reaches the server before them.
    void this.release();
    const action = this.replica.newAction();
    const result = await run({ action });
    if (this.replica.heldAction() === action) this.hold({ kind: 'edit', action, notice });
    return result;
  }

  /** Holds a sharing request, stored before it's shown. */
  async request(request: HeldRequest, notice: NoticeText): Promise<void> {
    await this.release();
    // A request still being made stays stored until it's done, so it isn't lost to a crash.
    await this.making;
    await this.keyValue.set(REQUEST_KEY, request);
    if (this.revoked) return;
    this.hold({ kind: 'request', request, notice });
  }

  /** Cancels the held action: held edits are dropped, a held request is never made. */
  async undo(): Promise<void> {
    const held = this.current;
    if (held === null) return;
    this.clear();
    if (held.kind === 'edit') await this.replica.undoHeld();
    else await this.keyValue.set(REQUEST_KEY, null);
  }

  /** Applies the held action at once, as when its notice goes. */
  async apply(): Promise<void> {
    await this.release();
  }

  /** On start: makes a stored request left from the last run. */
  async resume(): Promise<void> {
    await this.making;
    if (this.revoked || this.current?.kind === 'request') return; // A held one is made when its notice goes.
    const stored = await this.keyValue.get(REQUEST_KEY);
    if (stored === null) return;
    const parsed = heldRequestSchema.safeParse(stored);
    if (!parsed.success) {
      await this.keyValue.set(REQUEST_KEY, null);
      return;
    }
    await this.make(parsed.data);
  }

  // Helpers

  private hold(held: Held): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.current = held;
    this.timer = this.timers.set(() => {
      if (this.current === held) void this.release();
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
   * Makes a stored request, then forgets it. Under an expired session it stays stored, and
   * `resume` makes it once logged in again; any other failure is reported, and it's dropped.
   */
  private make(request: HeldRequest): Promise<void> {
    const run = async (): Promise<void> => {
      try {
        const server = this.server();
        if (request.kind === 'invite') await server.invite(request.target, request.username, request.role);
        else for (const id of request.grantIds) await server.removeGrant(id);
      } catch (error) {
        if (sessionEnded(error)) return;
        this.onError(error);
      }
      if (this.revoked) return;
      await this.keyValue.set(REQUEST_KEY, null).catch(this.onError);
    };
    const making = this.making.then(run);
    this.making = making;
    return making;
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
