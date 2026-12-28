import type { Platform } from '@tdl/app-core';
import { openDeviceStore } from '@tdl/device-store';
import { createHttpTransport } from '@tdl/sync';
import { deviceInfo } from '../device-info.ts';
import type { TdlBridge } from './bridge.ts';

/**
 * The desktop app: the device's database and the session token in Electron's main process, reached
 * through the preload's bridge. If the main process couldn't open the database, its calls reject
 * (`storage-unavailable`), so `openStore` rejects while migrating and the app shows that it
 * couldn't start.
 */
export function electronPlatform(bridge: TdlBridge): Platform {
  return {
    auth: 'token',
    device: deviceInfo('electron', navigator.userAgent),
    openStore: () => openDeviceStore(bridge.db),
    loadToken: () => bridge.token.load(),
    saveToken: (token) => bridge.token.save(token),
    // The controller gives the transport its `baseUrl`; token platforms send no cookies.
    transport: (options) => createHttpTransport(options),
  };
}
