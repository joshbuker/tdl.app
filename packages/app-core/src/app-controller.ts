import { deviceField, deviceTimeZone, newId, noticeDurationMs, validateSetting, type AccountInput, type Id, type Page, type Person, type Settings, type TreeDirection, type TreePlace, type Validated } from '@tdl/domain';
import { DEVICE_KEY_PREFIX, NetworkError, Replica, ReplicaClosedError, type EditOptions, type FetchLike, type ReplicaStore, type Transport } from '@tdl/sync';
import { PageMemory, type PageMemoryView } from './page-memory.ts';
import { PeopleCache } from './people-cache.ts';
import { RecentItems } from './recent-items.ts';
import type { KeyValue, Platform } from './platform.ts';
import { ApiError, meSchema, ServerApi, type Me } from './server-api.ts';
import { SettingsStore } from './settings-store.ts';
import { TaskSearch } from './search.ts';
import { TimeZoneOffer } from './time-zone-offer.ts';
import { UndoController } from './undo.ts';

/**
 * `ready`'s `search` follows the replica's tasks, indexing large batches when the app is idle.
 * `ready` with `sessionEnded`: the session expired or ended, but the device keeps its data and
 * unsynced changes until the user logs in again (`logInAgain`) or logs out.
 */
export type AppState =
  | { kind: 'starting' }
  | { kind: 'logged-out' }
  | { kind: 'ready'; me: Me; replica: Replica; undo: UndoController; search: TaskSearch; sessionEnded: boolean };

export type LogOutResult = { kind: 'done' } | { kind: 'unsynced'; count: number; sessionEnded: boolean };

export interface AppControllerOptions {
  /** The server's URL, e.g. https://tdl.app, without a trailing slash. */
  baseUrl: string;
  platform: Platform;
  fetch?: FetchLike;
  /**
   * Receives errors that don't stop the app: a sync failing for an unexpected reason (the sync
   * status says it's stuck), or the device's data failing to wipe. Defaults to rethrowing them as
   * an unhandled rejection, so they are not hidden.
   */
  onError?: (error: unknown) => void;
  /** Hears of a link the server already had, kept though the user removed theirs (see `ReplicaOptions`). */
  onLinkKept?: () => void;
  /**
   * Runs search-indexing steps when the app is idle (see `TaskSearch`). Defaults to
   * `requestIdleCallback`, or a zero timeout; tests pass one they run by hand.
   */
  idle?: (fn: () => void) => void;
  /** This device's time zone. Defaults to `deviceTimeZone` from @tdl/domain; tests pass a fake. */
  deviceTimeZone?: () => string;
}

const rethrow = (error: unknown): void => {
  void Promise.reject(error instanceof Error ? error : new Error(String(error)));
};

/** The KeyValue key of the cached `GET /api/me`, so the app can start offline. */
const ME_KEY = 'me';

/**
 * The KeyValue key of the note that a logout has begun and may not have finished: `true`, or
 * nothing. An open replica never has one, except while logging out (see `finishOwedLogout`).
 */
const LOGOUT_OWED_KEY = `${DEVICE_KEY_PREFIX}logoutOwed`;

/** How long logging out waits for the server to end the session, before it goes on without. */
const SIGN_OUT_TIMEOUT_MS = 5_000;

/** How long it waits, before that, for the server to answer a held sharing request. */
const APPLY_TIMEOUT_MS = 5_000;

/** How long it tries to sync what hasn't synced, before it warns about it. */
const LAST_SYNC_TIMEOUT_MS = 5_000;

/** Resolves once `work` does or `ms` have passed, whichever is first; rejects if `work` does before that. */
async function atMost(ms: number, work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

const NO_SETTINGS: ReadonlyMap<string, unknown> = new Map();

/**
 * The app without its UI: starting up (offline first), logging in and out, and what happens when
 * the session expires or is revoked. UIs render `state()` and re-render on `onChange`.
 */
export class AppController {
  private readonly baseUrl: string;
  private readonly platform: Platform;
  private readonly fetch: FetchLike | undefined;
  private readonly onError: (error: unknown) => void;
  private readonly onLinkKept: () => void;
  private readonly idle: ((fn: () => void) => void) | undefined;
  private readonly deviceTimeZone: () => string;

  private current: AppState = { kind: 'starting' };
  private readonly listeners = new Set<() => void>();
  private storage: { replicaStore: ReplicaStore; keyValue: KeyValue } | null = null;
  private token: string | null = null;
  /** Stops relaying the open replica's changes. */
  private stopRelay: (() => void) | null = null;
  /** Stops the open replica's live updates. */
  private stopLive: (() => void) | null = null;
  /** The open replica's device ID while what the device is may still have to be recorded, else null. */
  private unrecordedDevice: string | null = null;
  /** Whether a sync has ended since the open replica last went live: until then its status says nothing. */
  private syncTried = false;
  /** The logout under way, once it's certain: asking again joins it (see `logOut`). */
  private leaving: Promise<void> | null = null;
  /** Storing the session of a new login by the same user (see `logInAgain`): a logout waits for it. */
  private returning: Promise<void> | null = null;
  /**
   * A login by the same user the server has yet to answer, or that is being stored (see
   * `logInAgain`). It never rejects. The next login waits for it: its answer may still set the
   * browser's cookie, or need its session ended. Logging out cancels it.
   */
  private loggingInAgain: { ended: Promise<void>; cancel: AbortController } | null = null;
  /** An owed logout being finished: asking again joins it (see `finishOwedLogout`). */
  private finishing: Promise<void> | null = null;
  private readonly settingsStore: SettingsStore;
  private readonly recentItems = new RecentItems();
  private readonly pageState: PageMemory;
  private readonly zoneOffer = new TimeZoneOffer();
  private readonly peopleCache: PeopleCache;
  /** Settles when the open replica's first sync attempt has ended or can't happen (see `firstSync`). */
  private firstSyncDone: Promise<void> = Promise.resolve();
  private settleFirstSync: () => void = () => undefined;

  constructor(options: AppControllerOptions) {
    this.baseUrl = options.baseUrl;
    this.platform = options.platform;
    this.fetch = options.fetch;
    const report = options.onError ?? rethrow;
    this.onError = (error) => {
      // Work the app does by itself (recording the device, a notice running out) that logging out cut short.
      if (!(error instanceof ReplicaClosedError)) report(error);
    };
    this.onLinkKept = options.onLinkKept ?? (() => undefined);
    this.idle = options.idle;
    this.deviceTimeZone = options.deviceTimeZone ?? deviceTimeZone;
    this.settingsStore = new SettingsStore(this.deviceTimeZone);
    this.pageState = new PageMemory(this.onError);
    this.peopleCache = new PeopleCache({
      ask: (ids) => this.api().people(ids),
      // Not under an ended session: it may by now be another user's.
      canAsk: () => this.current.kind === 'ready' && !this.current.sessionEnded,
      changed: () => {
        this.notify();
      },
      onError: this.onError,
    });
  }

  state(): AppState {
    return this.current;
  }

  /** Calls `listener` after the state changes, or the open replica does. Returns a function that unsubscribes. */
  onChange(listener: () => void): () => void {
    const entry = (): void => {
      listener();
    };
    this.listeners.add(entry);
    return () => {
      this.listeners.delete(entry);
    };
  }

  // Settings

  /** The effective settings: this device's override, then the account's value, then the default. */
  settings(): Settings {
    return this.settingsStore.effective(this.accountSettings());
  }

  /** The account's stored value of a setting, or undefined. */
  accountSetting(field: string): unknown {
    return this.accountSettings().get(field);
  }

  /** This device's override of a setting, or undefined. */
  deviceOverride(field: string): unknown {
    return this.settingsStore.get(field);
  }

  /** Changes a setting for the whole account; it syncs. The user's orders and their saved presets are held with an action (see `Replica.setSetting`). */
  async setAccountSetting(field: string, value: unknown, options?: EditOptions): Promise<Validated<void>> {
    return this.readyState().replica.setSetting(field, value, options);
  }

  /** Changes a setting for this device only; it is never synced. */
  async setDeviceOverride(field: string, value: unknown): Promise<Validated<void>> {
    this.readyState();
    const result = await this.settingsStore.set(field, value);
    if (result.ok) this.notify();
    return result;
  }

  /**
   * Changes a setting from outside Settings (e.g. the page switcher): where its effective value
   * comes from, this device's override if it has one, otherwise the account.
   */
  async changeSetting(field: string, value: unknown): Promise<Validated<void>> {
    return this.deviceOverride(field) === undefined ? this.setAccountSetting(field, value) : this.setDeviceOverride(field, value);
  }

  /** Removes this device's override, so the account's value (or the default) applies again. */
  async clearDeviceOverride(field: string): Promise<void> {
    this.readyState();
    await this.settingsStore.clear(field);
    this.notify();
  }

  // Time zone

  /** This device's time zone, or UTC if it can't be detected. */
  deviceZone(): string {
    return this.deviceTimeZone();
  }

  /** Whether the account's time zone is one this device doesn't know: dates follow the device's zone, with a notice. */
  timeZoneUnknown(): boolean {
    return this.settingsStore.timeZoneUnknown(this.accountSettings());
  }

  /** The zone to offer switching the account to, or null: the device's when it differs and wasn't dismissed; never when the account's zone is unknown here. */
  timeZoneOffer(): string | null {
    if (this.timeZoneUnknown()) return null;
    return this.zoneOffer.offer(this.settings().timeZone, this.deviceZone());
  }

  /** The user dismissed the offer to switch to the device's zone: stored, then listeners fire. */
  async dismissTimeZoneOffer(): Promise<void> {
    const zone = this.timeZoneOffer();
    if (zone === null) return;
    await this.zoneOffer.dismiss(zone);
    this.notify();
  }

  // Recent items

  /** The tasks recently opened and commands recently used on this device, newest first. */
  recent(): { taskIds: readonly Id[]; commandIds: readonly string[] } {
    return { taskIds: this.recentItems.tasks(), commandIds: this.recentItems.commands() };
  }

  /** The user opened a task: stored, then listeners fire. */
  async noteRecentTask(id: Id): Promise<void> {
    await this.recentItems.noteTask(id);
    this.notify();
  }

  /** The user ran a command: stored, then listeners fire. */
  async noteRecentCommand(id: string): Promise<void> {
    await this.recentItems.noteCommand(id);
    this.notify();
  }

  // Page memory

  /** The tree's open branches and direction, and the hints dismissed, on this device. */
  pageMemory(): PageMemoryView {
    return this.pageState.view();
  }

  /** `change` gets the places as they are by then. Shown at once, then stored, trimmed to the tasks on the device, those in the Trash included, as a task can come back. */
  async changeOpenPlaces(direction: TreeDirection, change: (places: readonly TreePlace[]) => TreePlace[]): Promise<void> {
    const { tasks, trash } = this.readyState().replica.state();
    const stored = this.pageState.changeOpenPlaces(direction, change, new Set([...tasks.keys(), ...trash.tasks.keys()]));
    this.notify();
    await stored;
  }

  /** Shown at once, then stored. */
  async setTreeReversed(reversed: boolean): Promise<void> {
    const stored = this.pageState.setReversed(reversed);
    this.notify();
    await stored;
  }

  /** Shown at once, then stored. */
  async dismissHint(page: Page): Promise<void> {
    const stored = this.pageState.dismissHint(page);
    this.notify();
    await stored;
  }

  // People

  /** The name of a person the user shares with, or null until known. */
  person(id: Id): Person | null {
    return this.peopleCache.get(id);
  }

  /** Asks for names not yet known, e.g. of history authors. Listeners fire when they arrive. */
  requestPeople(ids: Id[]): void {
    this.peopleCache.request(ids);
  }

  /**
   * Resolves at once if the replica held data when opened. Otherwise after its first sync attempt
   * ends (whether it worked or not), when the session has ended, or after `timeoutMs`: it never hangs.
   */
  async firstSync(timeoutMs: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    try {
      await Promise.race([this.firstSyncDone, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * With a stored replica and a cached `me`, opens it at once, then checks the session with the
   * server. Otherwise the server decides between `ready` and `logged-out`. An owed logout comes
   * first: it ends `logged-out` once the data is deleted, without waiting for the sign-out.
   */
  async start(): Promise<void> {
    const { replicaStore, keyValue } = await this.openStorage();
    if (await this.logoutOwed()) {
      await this.wipe();
      this.setState({ kind: 'logged-out' });
      void this.tryToFinishOwedLogout();
      return;
    }
    this.token = this.platform.auth === 'token' ? await this.platform.loadToken() : null;
    const stored = await replicaStore.load();
    const cached = meSchema.safeParse(await keyValue.get(ME_KEY));

    if (stored !== null && cached.success && stored.userId === cached.data.userId) {
      await this.open(cached.data);
      await this.checkSession();
      await this.goLive();
      return;
    }

    if (this.platform.auth === 'token' && this.token === null) {
      this.setState({ kind: 'logged-out' });
      return;
    }
    try {
      const me = await this.api().me();
      await this.enter(me);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'session-revoked') await this.wipe();
      if (error instanceof ApiError || error instanceof NetworkError) {
        // Offline with nothing stored: there's nothing to show but the login page.
        this.setState({ kind: 'logged-out' });
        return;
      }
      throw error;
    }
  }

  /**
   * Logs in, and opens the user's replica, replacing one stored for another user. Only while
   * logged out: otherwise it throws `not-logged-out` before asking the server, since the new
   * session would replace the one the open replica syncs with. An owed logout is finished first,
   * and if that fails, so does logging in.
   */
  async logIn(identifier: string, password: string): Promise<void> {
    await this.readyToLogIn();
    const { token } = await this.api(null).logIn(identifier, password);
    await this.enterWith(token);
  }

  /** Creates an account and logs in to it. Only while logged out, as `logIn`. */
  async signUp(input: AccountInput & { acceptTerms: boolean }): Promise<void> {
    await this.readyToLogIn();
    const { token } = await this.api(null).signUp(input);
    await this.enterWith(token);
    // A new account's time zone is the device's. Logging in to an existing one never changes it.
    await this.setAccountSetting('timeZone', this.deviceZone());
  }

  /**
   * After the session ended, logs in again as the same user and syncs the queued changes. Another
   * account is refused with `ApiError(403, 'different-user')`, and nothing changes. If a logout had
   * failed to delete the device's data, that is finished first, and a fresh replica opened: the
   * user chose to let go of what the old one held, so it must not sync now.
   */
  async logInAgain(identifier: string, password: string): Promise<void> {
    while (this.isEntryBusy()) await this.entryIdle();
    const state = this.current;
    if (state.kind !== 'ready' || !state.sessionEnded) throw new Error('session-not-ended');
    const cancel = new AbortController();
    const trying = this.returnAs(state, identifier, password, cancel.signal).finally(() => this.endUnwantedSession());
    const attempt = { ended: trying.catch(() => undefined), cancel };
    this.loggingInAgain = attempt;
    try {
      await trying;
    } finally {
      this.loggingInAgain = null;
    }
    // Not part of the attempt, so a login after logging out needn't wait for this sync.
    await this.goLive();
  }

  /** The part of `logInAgain` that a login after logging out has to wait for: up to storing the new session. */
  private async returnAs(state: Extract<AppState, { kind: 'ready' }>, identifier: string, password: string, signal: AbortSignal): Promise<void> {
    await this.finishOwedLogout();
    while (this.isLeaving()) await this.left();
    if (this.current !== state) return; // Logged out meanwhile.
    const { token } = await this.api(null).logIn(identifier, password, signal);
    const api = this.api(token);
    const me = await this.meOrEndSession(api, signal);
    while (this.isLeaving()) await this.left();
    if (this.current !== state) {
      // Logged out meanwhile. `endUnwantedSession` ends a cookie's session.
      if (this.platform.auth === 'token') await this.endNewSession(api);
      return;
    }
    if (me.userId !== state.me.userId) {
      await this.endNewSession(api);
      throw new ApiError(403, 'different-user');
    }
    const startAfresh = async (): Promise<void> => {
      try {
        await this.wipe();
        // A logout that failed since the request was made isn't the new session's. Signing out for
        // it, as `finishOwedLogout` does, would end that session.
        const { keyValue } = await this.openStorage();
        await keyValue.delete(LOGOUT_OWED_KEY);
      } catch (error) {
        await this.endNewSession(api);
        throw error;
      }
      await this.useTokenOrEndSession(token, api);
      await this.openAs(me);
    };
    const goOn = async (): Promise<void> => {
      await this.useTokenOrEndSession(token, api);
      // The same user's replica stays open, so edits made meanwhile stay in it; it syncs with the new session.
      state.replica.useTransport(this.transport());
      const { keyValue } = await this.openStorage();
      await keyValue.set(ME_KEY, { ...me });
      this.setState({ ...state, me, sessionEnded: false });
    };
    // A logout asked for now waits for this, so nothing is stored after it deleted the data.
    this.returning = (state.replica.closed() ? startAfresh() : goOn()).finally(() => {
      this.returning = null;
    });
    await this.returning;
  }

  /**
   * If the user was logged out during `logInAgain`, ends the session whose cookie its answer may
   * have set, whether it worked or not. If that fails, it's owed. A revocation logs out too, and
   * left no note. If the note can't be written, the session is still ended if it can be.
   */
  private async endUnwantedSession(): Promise<void> {
    while (this.isLeaving()) await this.left();
    if (this.current.kind !== 'logged-out' || this.platform.auth !== 'cookie') return;
    const { keyValue } = await this.openStorage();
    try {
      await keyValue.set(LOGOUT_OWED_KEY, true);
    } catch (error) {
      this.onError(error);
      await this.signOut().catch(this.reportUnlessServer);
      return;
    }
    await this.tryToFinishOwedLogout();
  }

  /**
   * Logs out: ends the session on the server if it can, and deletes the device's data either way. With
   * changes that still haven't synced after a last try, and no `choice`, changes nothing and reports them, so the user can choose. If
   * deleting fails it rejects, and the state stays `ready` with a closed replica: edits reject,
   * and logging out again tries again. Asked for more than once, it's one logout: a second one
   * ending later would delete the data of whoever had logged in since.
   */
  async logOut(choice?: 'discard'): Promise<LogOutResult> {
    // It may be opening a fresh replica, which is then the one to log out of.
    await this.returning?.catch(() => undefined);
    const state = this.current;
    if (state.kind === 'ready') {
      // A held change is applied first, so it's counted, and synced if it can be.
      await this.applyHeldChange(state, choice);
      if (choice === undefined) await this.syncBeforeLeaving(state.replica);
      // Logged out meanwhile, and perhaps someone else is in.
      if (this.current.kind !== 'ready' || this.current.replica !== state.replica) return { kind: 'done' };
      const count = state.replica.userPending().length;
      if (this.leaving === null && choice === undefined && count > 0) {
        return { kind: 'unsynced', count, sessionEnded: this.current.sessionEnded };
      }
    }
    this.leaving ??= this.leave().finally(() => {
      this.leaving = null;
    });
    await this.leaving;
    return { kind: 'done' };
  }

  /**
   * Applies a held change before logging out. A sharing request the server doesn't answer in time
   * is left to itself, as when offline. An edit that can't be applied rejects, so it isn't lost
   * without a word, unless the user chose to discard.
   */
  private async applyHeldChange(state: Extract<AppState, { kind: 'ready' }>, choice?: 'discard'): Promise<void> {
    await atMost(APPLY_TIMEOUT_MS, state.undo.apply());
    // An edit still being stored isn't under its notice yet, and one that failed to apply no longer is.
    const { replica } = state;
    if (choice === 'discard' || replica.closed() || !replica.holdsEdits()) return;
    await replica.applyHeld();
  }

  /** Syncs what the user made that hasn't synced, if it can, so a change made just before isn't warned about. */
  private async syncBeforeLeaving(replica: Replica): Promise<void> {
    const state = this.current;
    if (state.kind !== 'ready' || state.replica !== replica || state.sessionEnded) return;
    if (replica.closed() || replica.userPending().length === 0) return;
    // A failure leaves the changes to be counted, and shows in the sync status.
    await atMost(LAST_SYNC_TIMEOUT_MS, replica.sync().catch(() => undefined));
  }

  /**
   * Whether a logout is under way. To go on only when none is, loop on this around `left()`: with
   * no `await` after the last check, none can start in between.
   */
  private isLeaving(): boolean {
    return this.leaving !== null;
  }

  /** Resolves once the logout under way, if any, has ended, whether it worked or not. */
  private async left(): Promise<void> {
    await this.leaving?.catch(() => undefined);
  }

  /** Whether a logout or a `logInAgain` is under way, so no login may start. Looped on as `isLeaving` is. */
  private isEntryBusy(): boolean {
    return this.leaving !== null || this.loggingInAgain !== null;
  }

  /** Resolves once the logout and the `logInAgain` under way, if any, have ended, whether they worked or not. */
  private async entryIdle(): Promise<void> {
    await this.left();
    await this.loggingInAgain?.ended;
  }

  /**
   * Ends the session and deletes the device's data (see `logOut`), with a note on the device that
   * this is owed until it's done.
   */
  private async leave(): Promise<void> {
    // Each deletes the note, so this logout's own comes after them.
    await this.returning?.catch(() => undefined);
    await this.finishing?.catch(() => undefined);
    const { keyValue } = await this.openStorage();
    await keyValue.set(LOGOUT_OWED_KEY, true).catch(this.onError);
    // Before the session ends: a sync still running would go on under the next user's, and in their data.
    await this.closeReplica();
    // The data goes whatever sign-out answers: the server may be unreachable or failing.
    const ended = await this.signOut().then(
      () => true,
      () => false,
    );
    await this.wipe();
    // The data took a token with it, so no session is left on the device; a cookie would be.
    // If the note can't be deleted, finishing the logout again does no harm. The note stays while a
    // `logInAgain` is unanswered, as that may yet set a cookie: it finishes the logout once it ends.
    const gone = this.platform.auth === 'token' || (ended && this.loggingInAgain === null);
    if (gone) await keyValue.delete(LOGOUT_OWED_KEY).catch(this.onError);
    this.setState({ kind: 'logged-out' });
  }

  /** Ends the session on the server, or finds it already ended; rejects if it can't tell within 5 seconds. */
  private async signOut(): Promise<void> {
    try {
      await this.api().logOut(SIGN_OUT_TIMEOUT_MS);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
  }

  /** Whether a logout has begun that isn't known to have finished. */
  private async logoutOwed(): Promise<boolean> {
    const { keyValue } = await this.openStorage();
    return (await keyValue.get(LOGOUT_OWED_KEY)) !== null;
  }

  /**
   * Finishes a logout that couldn't, if one is owed: deletes the device's data, and ends the
   * session the browser still has a cookie for. Rejects if either fails, and it stays owed. Every
   * login waits for it, or the late answer to the sign-out would clear the new session's cookie.
   */
  private finishOwedLogout(): Promise<void> {
    const finish = async (): Promise<void> => {
      if (!(await this.logoutOwed())) return;
      await this.wipe();
      if (this.platform.auth === 'cookie') await this.signOut();
      const { keyValue } = await this.openStorage();
      await keyValue.delete(LOGOUT_OWED_KEY);
    };
    this.finishing ??= finish().finally(() => {
      this.finishing = null;
    });
    return this.finishing;
  }

  /** `finishOwedLogout` when nobody waits for it. If the server is why it can't, it stays owed without a word: the next login says so. */
  private async tryToFinishOwedLogout(): Promise<void> {
    await this.finishOwedLogout().catch(this.reportUnlessServer);
  }

  private readonly reportUnlessServer = (error: unknown): void => {
    if (!(error instanceof NetworkError || error instanceof ApiError)) this.onError(error);
  };

  /** The server's API (sharing, invitations, sessions) with the current session. */
  server(): ServerApi {
    return this.api();
  }

  /** Stops live updates and the replica's change relay, e.g. when the app is torn down. */
  close(): void {
    this.stopLive?.();
    this.stopLive = null;
    this.stopRelay?.();
    this.stopRelay = null;
  }

  // Helpers

  /** Stops live updates, and ends the open replica for good (see `Replica.close`), once its store writes have ended. */
  private async closeReplica(): Promise<void> {
    this.close();
    if (this.current.kind === 'ready') await this.current.replica.close();
  }

  /** Checks a new session's token with `me()`, and only then saves it and opens the user's replica. */
  private async enterWith(token: string | null): Promise<void> {
    const api = this.api(token);
    const me = await this.meOrEndSession(api);
    await this.useTokenOrEndSession(token, api);
    await this.enter(me);
  }

  /**
   * `useToken(token)` for a session just made; if the token can't be saved, puts the previous
   * token back, ends the new session (failing to is harmless) and rethrows, so it isn't left behind.
   */
  private async useTokenOrEndSession(token: string | null, api: ServerApi): Promise<void> {
    const previous = this.token;
    try {
      await this.useToken(token);
    } catch (error) {
      this.token = previous;
      await this.endNewSession(api);
      throw error;
    }
  }

  /** Ends a session just made that isn't wanted, so it isn't left behind, for at most 5 seconds. Failing to is harmless. */
  private async endNewSession(api: ServerApi): Promise<void> {
    await api.logOut(SIGN_OUT_TIMEOUT_MS).catch(() => undefined);
  }

  /** `api.me()`; if it fails, ends the session just made (failing to is harmless) and rethrows. */
  private async meOrEndSession(api: ServerApi, signal?: AbortSignal): Promise<Me> {
    try {
      return await api.me(signal);
    } catch (error) {
      await this.endNewSession(api);
      throw error;
    }
  }

  /** Opens the user's replica, caches their `me`, and syncs. */
  private async enter(me: Me): Promise<void> {
    await this.openAs(me);
    await this.goLive();
  }

  /** Opens the user's replica, and caches their `me`. */
  private async openAs(me: Me): Promise<void> {
    await this.open(me);
    const { keyValue } = await this.openStorage();
    await keyValue.set(ME_KEY, { ...me });
  }

  /**
   * Starts live updates and syncs, and makes a sharing request left held from the last run, unless
   * the session has ended (nothing is sent under a session that isn't the user's) or the replica is
   * closed, after a logout that couldn't delete the data. A sync failing for an unexpected reason
   * doesn't stop the app: the replica's status says sync is stuck, and the error goes to `onError`.
   */
  private async goLive(): Promise<void> {
    const state = this.current;
    if (state.kind !== 'ready' || state.sessionEnded || state.replica.closed()) {
      this.settleFirstSync();
      return;
    }
    this.stopLive = state.replica.startLive();
    this.syncTried = false;
    // This session's resolver: `open` replaces the field when another user logs in meanwhile.
    const settle = this.settleFirstSync;
    const synced = state.replica
      .sync()
      .catch(this.onError)
      .finally(() => {
        settle();
        this.syncEnded(state.replica);
      });
    await Promise.all([synced, state.undo.resume().catch(this.onError)]);
  }

  /** The sync made when `replica` went live has ended, whether it worked or not. */
  private syncEnded(replica: Replica): void {
    if (this.current.kind !== 'ready' || this.current.replica !== replica) return;
    this.syncTried = true;
    this.recordDevice();
  }

  /**
   * Records what this device is in the user's settings, for their own task history, once a sync has
   * worked and if it isn't what's stored. It waits while edits are held: writing a setting would
   * apply them early. Tried once per opened replica: a server older than the app refuses it, which
   * the replica drops without listing it, and the next start tries again.
   */
  private recordDevice(): void {
    const state = this.current;
    if (this.unrecordedDevice === null || !this.syncTried || state.kind !== 'ready' || state.sessionEnded) return;
    const { replica } = state;
    if (replica.status() !== 'ok' || replica.holdsEdits()) return;
    const field = deviceField(this.unrecordedDevice);
    this.unrecordedDevice = null;
    const { device } = this.platform;
    if (device === null) return;
    // Validated values have their keys in one order, whichever order the server stored them in.
    const [now, stored] = [device, replica.state().settings.get(field)].map((value) => JSON.stringify(validateSetting(field, value)));
    if (now !== stored) void replica.setSetting(field, device).catch(this.onError);
  }

  /**
   * Opens the user's replica with the current session, replacing any open one. A stored replica
   * of the same user is reopened, with its device ID; one of another user is replaced, with the
   * values kept beside it.
   */
  private async open(me: Me): Promise<void> {
    await this.closeReplica();
    const { replicaStore, keyValue } = await this.openStorage();
    const stored = await replicaStore.load();
    if (stored !== null && stored.userId !== me.userId) await keyValue.clear();
    const sameUser = stored?.userId === me.userId;
    const deviceId = stored !== null && sameUser ? stored.deviceId : newId();
    const replica = await Replica.open({
      store: replicaStore,
      transport: this.transport(),
      userId: me.userId,
      deviceId,
      onError: this.onError,
      onLinkKept: this.onLinkKept,
    });
    await this.settingsStore.load(keyValue);
    await this.peopleCache.load(keyValue);
    await this.recentItems.load(keyValue);
    await this.pageState.load(keyValue);
    await this.zoneOffer.load(keyValue);

    // A new device has nothing to show until its first sync; one that held data has.
    this.settleFirstSync();
    const held = stored !== null && sameUser && (stored.cursor > 0 || stored.confirmed.length > 0);
    this.firstSyncDone = held
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          this.settleFirstSync = resolve;
        });

    // Again, in case another was opened meanwhile.
    await this.closeReplica();
    this.stopRelay = replica.onChange(() => {
      this.replicaChanged(replica);
    });
    const undo = new UndoController({
      replica,
      server: () => this.undoServer(replica),
      keyValue,
      durationMs: () => noticeDurationMs(this.settings().noticeDuration),
      onError: this.onError,
    });
    // Searches made while a large batch is indexed scan titles only: listeners redo them once it's done.
    const search = new TaskSearch({
      ...(this.idle === undefined ? {} : { idle: this.idle }),
      onIndexed: () => {
        this.notify();
      },
    });
    search.update(replica.state().tasks);
    this.unrecordedDevice = deviceId;
    this.syncTried = false;
    this.setState({ kind: 'ready', me, replica, undo, search, sessionEnded: false });
    this.peopleCache.observe(replica.state());
  }

  /** Follows the open replica's session status, then relays the change. */
  private replicaChanged(replica: Replica): void {
    const state = this.current;
    if (state.kind !== 'ready' || state.replica !== replica) return;
    const status = replica.status();
    if (status === 'revoked') {
      // The replica has wiped its store; drop it, so nothing edits a wiped store.
      this.close();
      void this.wipe()
        .catch(this.onError)
        .finally(() => {
          if (this.current === state) this.setState({ kind: 'logged-out' });
        });
      return;
    }
    if (status === 'logged-out' && !state.sessionEnded) {
      this.endSession(state);
      return;
    }
    this.peopleCache.observe(replica.state());
    state.search.update(replica.state().tasks);
    this.notify();
    this.recordDevice();
  }

  /** Checks the session of the replica opened offline: an expired one ends it, a revoked one wipes. */
  private async checkSession(): Promise<void> {
    const state = this.current;
    if (state.kind !== 'ready') return;
    try {
      const me = await this.api().me();
      if (this.current !== state) return;
      if (me.userId !== state.me.userId) {
        // The session is another user's (e.g. they logged in elsewhere in this browser).
        this.endSession(state);
        return;
      }
      const { keyValue } = await this.openStorage();
      await keyValue.set(ME_KEY, { ...me });
      this.setState({ ...state, me });
    } catch (error) {
      if (this.current !== state) return;
      if (error instanceof ApiError && error.code === 'session-revoked') {
        await this.wipe();
        this.setState({ kind: 'logged-out' });
      } else if (error instanceof ApiError && error.status === 401) {
        this.endSession(state);
      }
      // Offline, or the server failing: keep working on the device.
    }
  }

  /**
   * Marks the session ended and stops live updates, so nothing is sent under a session that may by
   * now be another user's. The replica stays open for edits; `logInAgain` goes live again.
   */
  private endSession(state: Extract<AppState, { kind: 'ready' }>): void {
    this.stopLive?.();
    this.stopLive = null;
    this.settleFirstSync();
    this.setState({ ...state, sessionEnded: true });
  }

  /** Closes the replica and deletes the device's data and session token, with any held change. */
  private async wipe(): Promise<void> {
    if (this.current.kind === 'ready') await this.current.undo.undo().catch(this.onError);
    await this.closeReplica();
    this.settleFirstSync();
    this.settingsStore.reset();
    this.peopleCache.reset();
    this.recentItems.reset();
    this.pageState.reset();
    this.zoneOffer.reset();
    const { replicaStore, keyValue } = await this.openStorage();
    // The values beside the replica go first: if deleting stops midway, the replica left behind
    // still names its user, so `open()` clears anything kept for them before another user's.
    // The other way round, no replica would be left to say whose the values are.
    await keyValue.clear();
    await replicaStore.wipe();
    await this.useToken(null);
  }

  /**
   * The server API for `replica`'s held sharing requests. Under an ended session (or once the
   * replica is closed) it refuses as the server would, so the request waits for `logInAgain`.
   */
  private undoServer(replica: Replica): ServerApi {
    const state = this.current;
    if (state.kind !== 'ready' || state.replica !== replica || replica.closed() || state.sessionEnded) throw new ApiError(401, 'session-ended');
    return this.api();
  }

  private readyState(): Extract<AppState, { kind: 'ready' }> {
    if (this.current.kind !== 'ready') throw new Error('not-ready');
    return this.current;
  }

  private accountSettings(): ReadonlyMap<string, unknown> {
    return this.current.kind === 'ready' ? this.current.replica.state().settings : NO_SETTINGS;
  }

  private requireLoggedOut(): void {
    if (this.current.kind !== 'logged-out') throw new Error('not-logged-out');
  }

  /**
   * Waits for a logout or `logInAgain` still under way, and finishes an owed logout, so a login can
   * go ahead. Being logged out doesn't mean the logout has ended: a revocation found during it gets
   * there first, and the logout would then delete the new user's data. Throws `not-logged-out`
   * unless logged out, before and after.
   */
  private async readyToLogIn(): Promise<void> {
    this.requireLoggedOut();
    do {
      while (this.isEntryBusy()) await this.entryIdle();
      await this.finishOwedLogout();
    } while (this.isEntryBusy());
    this.requireLoggedOut();
  }

  /** A sync transport with the current session. */
  private transport(): Transport {
    return this.platform.transport({
      baseUrl: this.baseUrl,
      credentials: this.credentials(),
      ...(this.token === null ? {} : { token: this.token }),
      ...(this.fetch === undefined ? {} : { fetch: this.fetch }),
    });
  }

  /** Token platforms send no cookies; the web sends its session cookie. */
  private credentials(): 'include' | 'omit' {
    return this.platform.auth === 'token' ? 'omit' : 'include';
  }

  private async useToken(token: string | null): Promise<void> {
    if (this.platform.auth !== 'token') return;
    this.token = token;
    await this.platform.saveToken(token);
  }

  /** The server API with the current session, or with `token` (null for none). */
  private api(token: string | null = this.token): ServerApi {
    return new ServerApi({
      baseUrl: this.baseUrl,
      credentials: this.credentials(),
      ...(this.platform.auth === 'token' && token !== null ? { token } : {}),
      ...(this.fetch === undefined ? {} : { fetch: this.fetch }),
    });
  }

  private async openStorage(): Promise<{ replicaStore: ReplicaStore; keyValue: KeyValue }> {
    this.storage ??= await this.platform.openStore();
    return this.storage;
  }

  private setState(state: AppState): void {
    const previous = this.current;
    // A search left behind would go on indexing a large batch for a state that's gone.
    if (previous.kind === 'ready' && (state.kind !== 'ready' || state.search !== previous.search)) previous.search.dispose();
    this.current = state;
    if (state.kind === 'logged-out') this.loggingInAgain?.cancel.abort();
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
