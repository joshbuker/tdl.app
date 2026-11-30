import type { SqlMethod } from '@tdl/device-store';

/**
 * What Electron's preload exposes to the window as `window.tdl`: the device's database and the
 * session token, each call checked by the main process (sender, argument shapes, SQL).
 */
export interface TdlBridge {
  db: {
    exec(sql: string, params: unknown[], method: SqlMethod): Promise<{ rows: unknown[] }>;
    batch(
      queries: { sql: string; params: unknown[]; method: SqlMethod }[],
    ): Promise<{ rows: unknown[] }[]>;
  };
  token: {
    load(): Promise<string | null>;
    save(token: string | null): Promise<void>;
  };
}
