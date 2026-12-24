import { ACCOUNT_ONLY_SETTINGS, deviceTimeZone as detectDeviceTimeZone, resolveSettings, resolveTimeZone, validateSetting, type Settings, type Validated } from '@tdl/domain';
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
  /** Counts loads and resets, so a load or write of an earlier session is dropped. */
  private generation = 0;
  /** The latest write, so writes happen in order. */
  private writing: Promise<void> = Promise.resolve();
  private resolved: {
    account: ReadonlyMap<string, unknown>;
    overrides: ReadonlyMap<string, unknown>;
    settings: Settings;
    timeZoneUnknown: boolean;
  } | null = null;

  /** `deviceTimeZone` is the zone dates follow when the account's isn't known here. */
  private readonly deviceTimeZone: () => string;

  constructor(deviceTimeZone: () => string = detectDeviceTimeZone) {
    this.deviceTimeZone = deviceTimeZone;
  }

  /** Replaces what is in memory with what `keyValue` holds. */
  async load(keyValue: KeyValue): Promise<void> {
    const generation = ++this.generation;
    const stored = await keyValue.get(DEVICE_SETTINGS_KEY);
    if (generation !== this.generation) return;
    this.keyValue = keyValue;
    this.overrides = new Map(isObject(stored) ? Object.entries(stored) : []);
  }

  /** Forgets everything in memory (the stored values are cleared with the rest of the key-value store). */
  reset(): void {
    this.generation += 1;
    this.keyValue = null;
    this.overrides = new Map();
  }

  get(field: string): JsonValue | undefined {
    return this.overrides.get(field);
  }

  /** The effective settings: an override, then the account's value, then the default. Same object until an input changes. */
  effective(account: ReadonlyMap<string, unknown>): Settings {
    return this.resolve(account).settings;
  }

  /** Whether the account's time zone is one this device doesn't know, so its own zone is used instead. */
  timeZoneUnknown(account: ReadonlyMap<string, unknown>): boolean {
    return this.resolve(account).timeZoneUnknown;
  }

  private resolve(account: ReadonlyMap<string, unknown>): NonNullable<SettingsStore['resolved']> {
    const cached = this.resolved;
    if (cached?.account === account && cached.overrides === this.overrides) return cached;
    const zone = resolveTimeZone(account.get('timeZone'), this.deviceTimeZone());
    const settings = { ...resolveSettings(account, this.overrides), timeZone: zone.zone };
    this.resolved = { account, overrides: this.overrides, settings, timeZoneUnknown: zone.unknown };
    return this.resolved;
  }

  async set(field: string, value: unknown): Promise<Validated<void>> {
    if (ACCOUNT_ONLY_SETTINGS.includes(field)) return { ok: false, errors: [{ field, code: 'forbidden' }] };
    const valid = validateSetting(field, value);
    if (!valid.ok) return valid;
    await this.change((overrides) => overrides.set(field, valid.value));
    return { ok: true, value: undefined };
  }

  async clear(field: string): Promise<void> {
    if (!this.overrides.has(field)) return;
    await this.change((overrides) => overrides.delete(field));
  }

  /**
   * Applies `edit` to a copy of the latest overrides at once, so overlapping changes all count,
   * then stores them. Writes go one after another, each of what is in memory by then.
   */
  private async change(edit: (overrides: Map<string, JsonValue>) => unknown): Promise<void> {
    const keyValue = this.keyValue;
    if (keyValue === null) throw new Error('not-loaded');
    const next = new Map(this.overrides);
    edit(next);
    this.overrides = next;
    const generation = this.generation;
    const write = this.writing.then(async () => {
      // A reset or reload meanwhile has its own values: nothing of this session is written.
      if (generation === this.generation) await keyValue.set(DEVICE_SETTINGS_KEY, Object.fromEntries(this.overrides));
    });
    this.writing = write.catch(() => undefined);
    await write;
  }
}
