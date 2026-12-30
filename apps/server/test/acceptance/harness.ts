// Drives the slice headlessly, the way a device does: through the HTTP API, a Replica, and the domain.
import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import {
  buildGraph,
  defaultPresetView,
  newId,
  nextUpTaskIds,
  presetTasks,
  taskDates,
  upcomingTasks,
  userGraph,
  type Id,
  type BasePreset,
  type PresetInput,
  type PresetResult,
  type PresetView,
  type Role,
  type Task,
  type TaskDates,
  type UpcomingResult,
} from '@tdl/domain';
import {
  createClock,
  createHttpTransport,
  MemoryStore,
  PROTOCOL_HEADER,
  PROTOCOL_VERSION,
  Replica,
  accessData,
  type FetchLike,
  type Operation,
  type PushResult,
  type RecordRef,
  type ReplicaStore,
  type Transport,
} from '@tdl/sync';
import { expect } from 'vitest';
import { buildApp } from '../../src/app.ts';
import type { Db } from '../../src/db/client.ts';
import { createFeedTransaction, type FeedTransaction } from '../../src/sync/feed-transaction.ts';
import { createNotifier } from '../../src/sync/notifier.ts';
import { purgeExpired } from '../../src/sync/purge.ts';
import { testConfig, testDb } from '../db.ts';

export const PASSWORD = 'correct horse battery';

export interface User {
  userId: Id;
  username: string;
  email: string;
  token: string;
  defaultListId: Id;
}

export interface Reply {
  status: number;
  body: unknown;
}

export interface RequestOptions {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface Target {
  kind: 'list' | 'task';
  id: Id;
}

/** Whether a device can reach the server. Devices are online unless a test takes them offline. */
export class Network {
  online = true;

  readonly fetch: FetchLike = (url, init) => (this.online ? fetch(url, init) : Promise.reject(new TypeError('fetch failed')));
}

export interface DeviceOptions {
  /** Another session's token, e.g. from `logIn`. Defaults to the session made at sign-up. */
  token?: string;
  network?: Network;
  now?: () => number;
  /** Wraps the device's HTTP transport, e.g. to inject faults. */
  wrap?: (transport: Transport) => Transport;
  /** The protocol version the device's app speaks. Defaults to PROTOCOL_VERSION. */
  protocolVersion?: string;
  /** An existing device's store and ID, to reopen it (e.g. after updating the app). Default to a new device. */
  store?: ReplicaStore;
  deviceId?: string;
}

/** JSON requests to one server, sending its protocol version. */
class Api {
  private readonly url: string;
  /** The Origin the requests send, as a browser would: the server's own. */
  private readonly origin: string;
  private readonly protocolVersion: string;

  constructor(url: string, origin: string, protocolVersion: string) {
    this.url = url;
    this.origin = origin;
    this.protocolVersion = protocolVersion;
  }

  async request(method: string, path: string, { token, body, headers = {} }: RequestOptions = {}): Promise<Reply & { headers: Headers }> {
    const response = await fetch(`${this.url}${path}`, {
      method,
      headers: {
        // Real clients are browsers or webviews, which always send an Origin. Better Auth refuses email sign-in and sign-up from a fetch without one.
        origin: this.origin,
        [PROTOCOL_HEADER]: this.protocolVersion,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown), headers: response.headers };
  }
}

/** A running server on its own database, and the requests a test makes of it. */
export class TestServer {
  readonly url: string;
  /** The Origin a browser would send to this server. */
  readonly origin: string;
  readonly close: () => Promise<void>;
  /** The server's database, for checks the API doesn't offer. */
  readonly db: Db;
  /** Opens a transaction that may write the feed, notifying devices after it commits, as the server does. */
  readonly feedTransaction: FeedTransaction;
  private readonly api: Api;
  private readonly names = new Map<string, number>();
  private readonly clock = createClock('acceptance', () => Date.now());

  constructor(url: string, origin: string, close: () => Promise<void>, db: Db, protocolVersion: string, feedTransaction: FeedTransaction) {
    this.url = url;
    this.origin = origin;
    this.close = close;
    this.db = db;
    this.feedTransaction = feedTransaction;
    this.api = new Api(url, origin, protocolVersion);
  }

  /** Runs the 30-day purge as the server's job would at `now` (the job itself is off in tests). Returns how many items it purged. */
  purgeExpired(now: Date): Promise<number> {
    return purgeExpired(this.feedTransaction, now);
  }

  request(method: string, path: string, options?: RequestOptions): Promise<Reply & { headers: Headers }> {
    return this.api.request(method, path, options);
  }

  /** Signs up a new account. Each file shares a server, so a repeated name gets a number. */
  async signUp(name: string): Promise<User> {
    const username = this.uniqueName(name);
    const email = `${username.toLowerCase()}@example.com`;
    const body = { username, email, password: PASSWORD, givenName: name, familyName: 'Example', acceptTerms: true };
    const reply = await this.request('POST', '/api/auth/sign-up/email', { body });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const token = tokenOf(reply.headers);
    const me = (await this.request('GET', '/api/me', { token })).body as { userId: Id; defaultListId: Id };
    return { userId: me.userId, username, email, token, defaultListId: me.defaultListId };
  }

  /** Logs in by username (or `identifier: 'email'`), returning the new session's token. */
  async logIn(user: User, { identifier = 'username', userAgent = 'acceptance' }: { identifier?: 'username' | 'email'; userAgent?: string } = {}): Promise<string> {
    const body = identifier === 'email' ? { email: user.email, password: PASSWORD } : { username: user.username, password: PASSWORD };
    const reply = await this.request('POST', `/api/auth/sign-in/${identifier}`, { body, headers: { 'user-agent': userAgent } });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    return tokenOf(reply.headers);
  }

  /** A new device for the user, with an empty store (unless given one), synced once if it is online. */
  async device(
    user: User,
    { token = user.token, network = new Network(), now, wrap = (t) => t, protocolVersion, store = new MemoryStore(), deviceId = newId() }: DeviceOptions = {},
  ): Promise<Replica> {
    const replica = await Replica.open({
      store,
      transport: wrap(
        createHttpTransport({ baseUrl: this.url, token, fetch: network.fetch, ...(protocolVersion === undefined ? {} : { protocolVersion }) }),
      ),
      userId: user.userId,
      deviceId,
      ...(now === undefined ? {} : { now }),
    });
    await replica.sync();
    return replica;
  }

  /** The owner invites the invitee to the target, and the invitee accepts. */
  async share(owner: User, target: Target, invitee: User, role: Exclude<Role, 'owner'>): Promise<void> {
    const invitation = await this.request('POST', '/api/invitations', { token: owner.token, body: { target, username: invitee.username, role } });
    expect(invitation.status, JSON.stringify(invitation.body)).toBe(201);
    const { id } = invitation.body as { id: Id };
    expect((await this.request('POST', `/api/invitations/${id}/accept`, { token: invitee.token })).status).toBe(204);
  }

  /** Pushes one content change to a task straight to the server, bypassing the Replica's own checks. */
  pushEdit(user: User, taskId: Id, field: string, value: string | null): Promise<PushResult> {
    return this.push(user, { type: 'task', id: taskId }, { meta: null, content: { field, value, replaces: null } });
  }

  /** Pushes one operation straight to the server, bypassing the Replica's own checks. */
  async push(user: User, record: RecordRef, change: Pick<Operation, 'meta' | 'content'>): Promise<PushResult> {
    const op: Operation = { id: newId(), action: newId(), hlc: this.clock.tick(), record, ...change };
    const reply = await this.request('POST', '/api/sync/push', { token: user.token, body: { ops: [op] } });
    expect(reply.status).toBe(200);
    const [result] = (reply.body as { results: PushResult[] }).results;
    if (result === undefined) throw new Error('no push result');
    return result;
  }

  private uniqueName(name: string): string {
    const count = (this.names.get(name) ?? 0) + 1;
    this.names.set(name, count);
    return count === 1 ? name : `${name}${String(count)}`;
  }
}

function tokenOf(headers: Headers): string {
  const token = headers.get('set-auth-token');
  if (token === null || token === '') throw new Error('no set-auth-token header');
  return token;
}

/** Starts the server on a fresh database, listening on a free port. `protocolVersion` defaults to PROTOCOL_VERSION. */
export async function startServer({ protocolVersion = PROTOCOL_VERSION }: { protocolVersion?: string } = {}): Promise<TestServer> {
  const database = await testDb();
  const config = testConfig(database.url);
  const notifier = createNotifier();
  const app = await buildApp(config, { db: database.db, protocolVersion, notifier, purgeIntervalMs: null });
  const url = await app.listen({ port: 0, host: '127.0.0.1' });
  return new TestServer(url, config.origin, async () => {
    await app.close();
    await database.close();
  }, database.db, protocolVersion, createFeedTransaction(database.db, notifier));
}

const MAX_ROUNDS = 10;

const fingerprint = (replica: Replica): string => {
  const { lists, tasks, links, subtasks, tags, taggings, grants, trash } = replica.state();
  const trashed = [[...trash.lists], [...trash.tasks], [...trash.links], [...trash.subtasks], [...trash.taggings], [...trash.listMarks]];
  return JSON.stringify([[...lists], [...tasks], [...links], [...subtasks], [...tags], [...taggings], [...grants], trashed, replica.pending().length, replica.rejected().length]);
};

/**
 * Syncs every replica, round after round, until a whole round leaves each one unchanged with
 * nothing pending: then nothing was pushed, so every pull has brought everything there is.
 */
export async function settle(...replicas: Replica[]): Promise<void> {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const before = replicas.map(fingerprint);
    for (const replica of replicas) await replica.sync();
    const unchanged = replicas.every((replica, i) => fingerprint(replica) === before[i] && replica.pending().length === 0);
    if (unchanged) return;
  }
  throw new Error(`replicas did not settle in ${String(MAX_ROUNDS)} rounds`);
}

/** The titles of the replica's next-up tasks, sorted. */
export function nextUp(replica: Replica): string[] {
  const { tasks, links } = replica.state();
  const ids = nextUpTaskIds(buildGraph(tasks.values(), links.values()));
  return [...ids].map((id) => tasks.get(id)?.title ?? id).sort();
}

/**
 * The dates of every task the user sees on this device, by title: "now" is the given instant, in
 * the given zone (London by default).
 */
export function datesByTitle(replica: Replica, user: User, now: string, timeZone = 'Europe/London'): Map<string, TaskDates> {
  const state = replica.state();
  const g = userGraph(accessData(state), state.tasks.values(), state.links.values(), user.userId);
  const dates = taskDates(g, { timeZone, now: Temporal.Instant.from(now) });
  return new Map([...dates].map(([id, d]) => [g.tasks.get(id)?.title ?? id, d]));
}

/** What a preset works from on this device at `now`, as the app passes it. */
function presetInput(replica: Replica, user: User, now: string, timeZone: string): PresetInput {
  const state = replica.state();
  return {
    access: accessData(state),
    lists: state.lists,
    tasks: state.tasks.values(),
    links: state.links.values(),
    userId: user.userId,
    defaultListId: user.defaultListId,
    timeZone,
    now: Temporal.Instant.from(now),
    tags: state.tags,
    taggings: state.taggings.values(),
  };
}

/** What a preset shows the user on this device at `now`, from the preset's default view with `view` applied (London by default). */
export function presetShown(
  replica: Replica,
  user: User,
  preset: Exclude<BasePreset, 'upcoming'>,
  now: string,
  view: Partial<PresetView> = {},
  timeZone = 'Europe/London',
): PresetResult {
  return presetTasks(presetInput(replica, user, now, timeZone), preset, { ...defaultPresetView(preset), ...view });
}

/** What Upcoming shows the user on this device at `now`. */
export function upcomingShown(replica: Replica, user: User, now: string, view: Partial<PresetView> = {}, timeZone = 'Europe/London'): UpcomingResult {
  return upcomingTasks(presetInput(replica, user, now, timeZone), { ...defaultPresetView('upcoming'), ...view });
}

/** The replica's task with this title; fails the test if there is not exactly one. */
export function taskTitled(replica: Replica, title: string): Task {
  const matches = [...replica.state().tasks.values()].filter((t) => t.title === title);
  expect(matches.map((t) => t.title)).toEqual([title]);
  return matches[0] as Task;
}

/** The replica's task titles, sorted. */
export function titles(replica: Replica): string[] {
  return [...replica.state().tasks.values()].map((t) => t.title).sort();
}

/** Unwraps a successful result, failing the test otherwise. */
export function ok<T>(result: { ok: true; value: T } | { ok: false; errors: unknown }): T {
  if (!result.ok) expect.fail(`expected ok, got ${JSON.stringify(result.errors)}`);
  return result.value;
}

/** Timers a test runs by hand: `expire()` is the notice going. */
export class ManualTimers implements Timers {
  private readonly pending = new Map<number, () => void>();
  private next = 0;

  set(fn: () => void): unknown {
    this.next += 1;
    this.pending.set(this.next, fn);
    return this.next;
  }

  clear(handle: unknown): void {
    this.pending.delete(handle as number);
  }

  /** Runs every timer due, as if their notices had gone, and waits for what they started. */
  async expire(undo: UndoController): Promise<void> {
    for (const fn of [...this.pending.values()]) fn();
    this.pending.clear();
    await undo.apply(); // Settles once anything being applied has been.
  }

  count(): number {
    return this.pending.size;
  }
}

/** Undo over `replica`, for `user`'s session on `server`, with timers the test runs. */
export function withUndo(server: TestServer, user: User, replica: Replica) {
  const timers = new ManualTimers();
  const errors: unknown[] = [];
  const undo = new UndoController({
    replica,
    server: () => new ServerApi({ baseUrl: server.url, token: user.token, credentials: 'omit' }),
    keyValue: new MemoryKeyValue(),
    durationMs: () => 4500,
    onError: (error) => errors.push(error),
    timers,
  });
  return { undo, timers, errors };
}
