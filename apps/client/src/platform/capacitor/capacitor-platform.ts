import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import type { Platform } from '@tdl/app-core';
import { openDeviceStore } from '@tdl/device-store';
import { createHttpTransport } from '@tdl/sync';
import { deviceInfo } from '../device-info.ts';
import { capacitorDriver, secureDelete } from './capacitor-driver.ts';
import { secureTokenStore } from './capacitor-token.ts';

const DATABASE = 'tdl-app';

// One for the whole app: connections are tracked by this object, so a new one per `openStore` would
// never find the existing connection, and `checkConnectionsConsistency` would close it.
let sqlite: SQLiteConnection | undefined;

/** The Android app: the session token in the Keystore, and the device's database in native SQLite. */
export function capacitorPlatform(): Promise<Platform> {
  const tokens = secureTokenStore(SecureStorage);
  return Promise.resolve({
    auth: 'token',
    device: deviceInfo('capacitor', navigator.userAgent),
    openStore: async () => {
      sqlite ??= new SQLiteConnection(CapacitorSQLite);
      await sqlite.checkConnectionsConsistency();
      const exists = (await sqlite.isConnection(DATABASE, false)).result === true;
      const db = exists
        ? await sqlite.retrieveConnection(DATABASE, false)
        : await sqlite.createConnection(DATABASE, false, 'no-encryption', 1, false);
      await db.open();
      await secureDelete(db);
      return openDeviceStore(capacitorDriver(db));
    },
    loadToken: () => tokens.load(),
    saveToken: (token) => tokens.save(token),
    // The controller gives the transport its `baseUrl`; token platforms send no cookies.
    transport: (options) => createHttpTransport(options),
  });
}
