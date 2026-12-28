import type { ReplicaStore } from './store.ts';
import type { Transport } from './transport.ts';

/** The replica was closed (see `Replica.close`): it stores and sends nothing more. */
export class ReplicaClosedError extends Error {
  constructor() {
    super('replica-closed');
    this.name = 'ReplicaClosedError';
  }
}

/**
 * What a replica stores and sends through. Once closed, every store write and every request
 * rejects with `ReplicaClosedError`, a request still unanswered included, so whatever the replica
 * was in the middle of stops at its next step.
 */
export class Gate {
  private isClosed = false;
  /** Store writes started and not yet finished. */
  private readonly writes = new Set<Promise<void>>();

  get closed(): boolean {
    return this.isClosed;
  }

  /** Closes the gate at once, then waits for the store writes already started, but not for the network. */
  async close(): Promise<void> {
    this.isClosed = true;
    await Promise.allSettled([...this.writes]);
  }

  /** `store` until the gate closes. Writes still start as they're called, so they keep their order. */
  store(store: ReplicaStore): ReplicaStore {
    return {
      load: () => store.load(),
      init: (userId, deviceId) => this.write(() => store.init(userId, deviceId)),
      appendConfirmed: (ops, cursor) => this.write(() => store.appendConfirmed(ops, cursor)),
      forget: (record, cursor) => this.write(() => store.forget(record, cursor)),
      purge: (record, cursor) => this.write(() => store.purge(record, cursor)),
      putUnknown: (entries, cursor) => this.write(() => store.putUnknown(entries, cursor)),
      removeUnknown: (ids) => this.write(() => store.removeUnknown(ids)),
      putPending: (ops) => this.write(() => store.putPending(ops)),
      removePending: (id) => this.write(() => store.removePending(id)),
      putHeld: (action, ops) => this.write(() => store.putHeld(action, ops)),
      releaseHeld: () => this.write(() => store.releaseHeld()),
      dropHeld: () => this.write(() => store.dropHeld()),
      putRejected: (rejected) => this.write(() => store.putRejected(rejected)),
      removeRejected: (id) => this.write(() => store.removeRejected(id)),
      wipe: () => this.write(() => store.wipe()),
    };
  }

  /** `transport` until the gate closes. Subscribing after that does nothing. */
  transport(transport: Transport): Transport {
    return {
      push: (ops) => this.request(() => transport.push(ops)),
      pull: (after, limit) => this.request(() => transport.pull(after, limit)),
      subscribe: (onFeed) => (this.isClosed ? () => undefined : transport.subscribe(onFeed)),
      serverVersion: () => transport.serverVersion(),
    };
  }

  private write(start: () => Promise<void>): Promise<void> {
    if (this.isClosed) return Promise.reject(new ReplicaClosedError());
    const written = start();
    this.writes.add(written);
    const finished = (): void => {
      this.writes.delete(written);
    };
    written.then(finished, finished);
    return written;
  }

  /** What comes back after closing, an answer or a failure, is dropped. */
  private async request<T>(send: () => Promise<T>): Promise<T> {
    this.requireOpen();
    const [answer] = await Promise.allSettled([send()]);
    this.requireOpen();
    if (answer.status === 'rejected') throw answer.reason;
    return answer.value;
  }

  private requireOpen(): void {
    if (this.isClosed) throw new ReplicaClosedError();
  }
}
