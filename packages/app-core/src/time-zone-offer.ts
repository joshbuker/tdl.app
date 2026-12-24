import { z } from 'zod';
import type { KeyValue } from './platform.ts';

/** The KeyValue key of the time zones whose offer to switch the user dismissed, on this device. */
export const DISMISSED_ZONES_KEY = 'timeZone.dismissed';

const storedSchema = z.array(z.string());

/**
 * The offer to switch the account's time zone to the device's (Time zone spec). A dismissal is
 * stored before the offer changes, and is kept on this device only.
 */
export class TimeZoneOffer {
  private keyValue: KeyValue | null = null;
  private dismissed: string[] = [];
  /** Counts loads and resets, so a load or write of an earlier session doesn't land in this one. */
  private generation = 0;
  /** The last write: each waits for the one before, so two at once don't lose one of their zones. */
  private writes: Promise<void> = Promise.resolve();

  /** Replaces what is in memory with what `keyValue` holds. */
  async load(keyValue: KeyValue): Promise<void> {
    const generation = ++this.generation;
    const stored = await keyValue.get(DISMISSED_ZONES_KEY);
    if (generation !== this.generation) return;
    this.keyValue = keyValue;
    const parsed = storedSchema.safeParse(stored);
    this.dismissed = parsed.success ? parsed.data : [];
  }

  /** Forgets them in memory (the stored values are cleared with the rest of the key-value store). */
  reset(): void {
    this.generation += 1;
    this.keyValue = null;
    this.dismissed = [];
  }

  /** The zone to offer, or null: the device's when it differs from the account's and isn't dismissed. */
  offer(accountZone: string, deviceZone: string): string | null {
    return deviceZone !== accountZone && !this.dismissed.includes(deviceZone) ? deviceZone : null;
  }

  /** Stores that the offer to switch to `zone` was dismissed; once stored, `offer` stops offering it. */
  dismiss(zone: string): Promise<void> {
    const { generation } = this;
    const run = this.writes.then(async () => {
      const { keyValue } = this;
      if (keyValue === null || generation !== this.generation) return;
      const next = this.dismissed.includes(zone) ? this.dismissed : [...this.dismissed, zone];
      await keyValue.set(DISMISSED_ZONES_KEY, next);
      if (generation === this.generation) this.dismissed = next;
    });
    this.writes = run.catch(() => undefined);
    return run;
  }
}
