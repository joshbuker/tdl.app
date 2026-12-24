import { z } from 'zod';
import type { KeyValue } from './platform.ts';

/** The KeyValue keys of the recently opened tasks (IDs) and recently used commands (IDs), newest first. */
export const RECENT_TASKS_KEY = 'recent.tasks';
export const RECENT_COMMANDS_KEY = 'recent.commands';
/** How many of each are kept. */
export const RECENT_LIMIT = 10;

const storedSchema = z.array(z.string());

/**
 * What search shows when opened empty (Search tasks spec): the tasks the user recently opened and
 * the commands they recently used, on this device only. Each is stored before it's shown.
 */
export class RecentItems {
  private keyValue: KeyValue | null = null;
  private taskIds: string[] = [];
  private commandIds: string[] = [];
  /** Counts loads and resets, so a load or write of an earlier session doesn't land in this one. */
  private generation = 0;
  /** The last write: each waits for the one before, so two at once don't lose one of their IDs. */
  private writes: Promise<void> = Promise.resolve();

  /** Replaces what is in memory with what `keyValue` holds. */
  async load(keyValue: KeyValue): Promise<void> {
    const generation = ++this.generation;
    const [tasks, commands] = await Promise.all([keyValue.get(RECENT_TASKS_KEY), keyValue.get(RECENT_COMMANDS_KEY)]);
    if (generation !== this.generation) return;
    this.keyValue = keyValue;
    this.taskIds = parsed(tasks);
    this.commandIds = parsed(commands);
  }

  /** Forgets them in memory (the stored values are cleared with the rest of the key-value store). */
  reset(): void {
    this.generation += 1;
    this.keyValue = null;
    this.taskIds = [];
    this.commandIds = [];
  }

  tasks(): readonly string[] {
    return this.taskIds;
  }

  commands(): readonly string[] {
    return this.commandIds;
  }

  /** The user opened a task: it goes first. */
  noteTask(id: string): Promise<void> {
    return this.write(async (generation) => {
      const next = withFirst(this.taskIds, id);
      if (await this.store(RECENT_TASKS_KEY, next, generation)) this.taskIds = next;
    });
  }

  /** The user ran a command: it goes first. */
  noteCommand(id: string): Promise<void> {
    return this.write(async (generation) => {
      const next = withFirst(this.commandIds, id);
      if (await this.store(RECENT_COMMANDS_KEY, next, generation)) this.commandIds = next;
    });
  }

  /** Runs `fn` after the writes before it, with the session it was asked in. */
  private write(fn: (generation: number) => Promise<void>): Promise<void> {
    const { generation } = this;
    const run = this.writes.then(() => fn(generation));
    this.writes = run.catch(() => undefined);
    return run;
  }

  /** Stores `ids` under `key`; false if not loaded, or not in session `generation` any more. */
  private async store(key: string, ids: string[], generation: number): Promise<boolean> {
    const { keyValue } = this;
    if (keyValue === null || generation !== this.generation) return false;
    await keyValue.set(key, ids);
    return generation === this.generation;
  }
}

function parsed(value: unknown): string[] {
  const result = storedSchema.safeParse(value);
  return result.success ? result.data.slice(0, RECENT_LIMIT) : [];
}

function withFirst(ids: readonly string[], id: string): string[] {
  return [id, ...ids.filter((other) => other !== id)].slice(0, RECENT_LIMIT);
}
