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
  async noteTask(id: string): Promise<void> {
    const next = withFirst(this.taskIds, id);
    if (await this.store(RECENT_TASKS_KEY, next)) this.taskIds = next;
  }

  /** The user ran a command: it goes first. */
  async noteCommand(id: string): Promise<void> {
    const next = withFirst(this.commandIds, id);
    if (await this.store(RECENT_COMMANDS_KEY, next)) this.commandIds = next;
  }

  /** Stores `ids` under `key`; false if not loaded, or reset meanwhile. */
  private async store(key: string, ids: string[]): Promise<boolean> {
    const { keyValue, generation } = this;
    if (keyValue === null) return false;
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
