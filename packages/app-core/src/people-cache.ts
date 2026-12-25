import type { Id, Person } from '@tdl/domain';
import { NetworkError, type DeviceState } from '@tdl/sync';
import { z } from 'zod';
import type { KeyValue } from './platform.ts';
import { ApiError, personSchema } from './server-api.ts';

/** The KeyValue key of the known people (an object of ID to `Person`). */
export const PEOPLE_KEY = 'people';

/** The server answers at most this many IDs a request. */
const BATCH_SIZE = 200;

const storedSchema = z.record(z.string(), personSchema);

export interface PeopleCacheOptions {
  /** `ServerApi.people`: the people among `ids` that the server answers. */
  ask: (ids: Id[]) => Promise<Person[]>;
  /** False while a request must not be sent, e.g. under a session that has ended. */
  canAsk: () => boolean;
  /** Called when a person became known. */
  changed: () => void;
  /** Receives failures that are not the network or the server refusing. */
  onError: (error: unknown) => void;
}

/**
 * The names of the people the user shares with. It asks the server for IDs that appear in the
 * replica's state (list owners, grant holders) or that were requested, one request at a time. A
 * failed request is tried again only when `observe` or `request` is next called, never in a loop.
 */
export class PeopleCache {
  private people = new Map<Id, Person>();
  private keyValue: KeyValue | null = null;
  /** IDs wanted and neither known nor refused. */
  private readonly wanted = new Set<Id>();
  /** IDs the server left out of an answer: not asked again until the app restarts. */
  private readonly unanswered = new Set<Id>();
  private inFlight = false;
  /** Counts loads and resets, so an answer to an earlier session is dropped. */
  private generation = 0;
  private readonly options: PeopleCacheOptions;

  constructor(options: PeopleCacheOptions) {
    this.options = options;
  }

  /** Replaces what is in memory with what `keyValue` holds. */
  async load(keyValue: KeyValue): Promise<void> {
    const generation = ++this.generation;
    const stored = storedSchema.safeParse(await keyValue.get(PEOPLE_KEY));
    if (generation !== this.generation) return;
    this.keyValue = keyValue;
    this.people = new Map(stored.success ? Object.entries(stored.data) : []);
    this.forgetRequests();
  }

  /** Forgets everything in memory (the stored values are cleared with the rest of the key-value store). */
  reset(): void {
    this.generation += 1;
    this.keyValue = null;
    this.people = new Map();
    this.forgetRequests();
  }

  get(id: Id): Person | null {
    return this.people.get(id) ?? null;
  }

  /** Asks for the names of `ids` not yet known. */
  request(ids: Id[]): void {
    this.want(ids);
    this.pump();
  }

  /**
   * Asks for the names of users the state mentions: list owners and grant holders, and in the Trash,
   * the owners of trashed lists and whoever trashed an item (a list known only by its mark included).
   */
  observe(state: DeviceState): void {
    const { trash } = state;
    this.want([
      ...[...state.lists.values()].map((list) => list.ownerId),
      ...[...state.grants.values()].map((grant) => grant.userId),
      ...[...trash.lists.values()].flatMap((list) => [list.ownerId, list.trashed.by]),
      ...[...trash.tasks.values()].flatMap((task) => (task.trashed === null ? [] : [task.trashed.by])),
      ...[...trash.listMarks.values()].map((mark) => mark.by),
    ]);
    this.pump();
  }

  private want(ids: Id[]): void {
    for (const id of ids) {
      if (!this.people.has(id) && !this.unanswered.has(id)) this.wanted.add(id);
    }
  }

  private forgetRequests(): void {
    this.wanted.clear();
    this.unanswered.clear();
    this.inFlight = false;
  }

  private pump(): void {
    if (this.inFlight || this.wanted.size === 0 || !this.options.canAsk()) return;
    const generation = this.generation;
    const ids = [...this.wanted].slice(0, BATCH_SIZE);
    this.inFlight = true;
    // `Promise.resolve().then`, so a synchronous throw from `ask` is a failed request too.
    Promise.resolve()
      .then(() => this.options.ask(ids))
      .then(
        (answered) => this.answered(generation, ids, answered),
        (error: unknown) => {
          if (generation !== this.generation) return;
          this.inFlight = false;
          // Offline or refused: ask again on the next state change.
          if (!(error instanceof ApiError) && !(error instanceof NetworkError)) this.options.onError(error);
        },
      )
      .catch(this.options.onError);
  }

  private async answered(generation: number, ids: Id[], answered: Person[]): Promise<void> {
    if (generation !== this.generation) return;
    const asked = new Set(ids);
    for (const person of answered) {
      if (!asked.has(person.id)) continue;
      this.people.set(person.id, person);
    }
    for (const id of ids) {
      this.wanted.delete(id);
      if (!this.people.has(id)) this.unanswered.add(id);
    }
    this.inFlight = false;
    this.options.changed();
    try {
      await this.keyValue?.set(PEOPLE_KEY, Object.fromEntries([...this.people].map(([id, person]) => [id, { ...person }])));
    } finally {
      // Whatever came in meanwhile goes in the next request.
      if (generation === this.generation) this.pump();
    }
  }
}
