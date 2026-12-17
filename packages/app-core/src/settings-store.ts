import { resolveSettings, validateSetting, type Settings, type Validated } from '@tdl/domain';
import type { JsonValue } from '@tdl/sync';
import type { KeyValue } from './platform.ts';

/** The KeyValue key of this device's setting overrides (an object of field to value). */
export const DEVICE_SETTINGS_KEY = 'device-settings';

const isObject = (value: JsonValue | null): value is { [key: string]: JsonValue } => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * This device's setting overrides: kept in memory so they can be read at once, and written through
 * to the key-value store. They are never synced.
 */
export class SettingsStore {
  private overrides = new Map<string, JsonValue>();
  private keyValue: KeyValue | null = null;
  private resolved: { account: ReadonlyMap<string, unknown>; overrides: ReadonlyMap<string, unknown>; settings: Settings } | null = null;

  /** Replaces what is in memory with what `keyValue` holds. */
  async load(keyValue: KeyValue): Promise<void> {
    const stored = await keyValue.get(DEVICE_SETTINGS_KEY);
    this.keyValue = keyValue;
    this.overrides = new Map(isObject(stored) ? Object.entries(stored) : []);
  }

  /** Forgets everything in memory (the stored values are cleared with the rest of the key-value store). */
  reset(): void {
    this.keyValue = null;
    this.overrides = new Map();
  }

  get(field: string): JsonValue | undefined {
    return this.overrides.get(field);
  }

  /** The effective settings: an override, then the account's value, then the default. Same object until an input changes. */
  effective(account: ReadonlyMap<string, unknown>): Settings {
    const cached = this.resolved;
    if (cached?.account === account && cached.overrides === this.overrides) return cached.settings;
    const settings = resolveSettings(account, this.overrides);
    this.resolved = { account, overrides: this.overrides, settings };
    return settings;
  }

  async set(field: string, value: unknown): Promise<Validated<void>> {
    const valid = validateSetting(field, value);
    if (!valid.ok) return valid;
    await this.save(new Map(this.overrides).set(field, valid.value));
    return { ok: true, value: undefined };
  }

  async clear(field: string): Promise<void> {
    if (!this.overrides.has(field)) return;
    const next = new Map(this.overrides);
    next.delete(field);
    await this.save(next);
  }

  private async save(next: Map<string, JsonValue>): Promise<void> {
    const keyValue = this.keyValue;
    if (keyValue === null) throw new Error('not-loaded');
    await keyValue.set(DEVICE_SETTINGS_KEY, Object.fromEntries(next));
    // Only if still the same session: a reset or reload meanwhile leaves its own values in place.
    if (this.keyValue === keyValue) this.overrides = next;
  }
}
