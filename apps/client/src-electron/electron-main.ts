// Electron's main process: wires the app scheme, the IPC layer, the database and the session token
// to Electron. The logic (path checks, sender checks, SQL checks, token rules) lives in modules
// without an Electron import, tested by Vitest.
import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  protocol,
  safeStorage,
  session,
  shell,
} from 'electron';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path, { join } from 'node:path';
import { nodeSqliteDriver } from '@tdl/device-store/node';
import { resolveElectronAssetsPath } from '#q-app/electron/main';
import enUS from '../src/i18n/en-US.json';
import {
  APP_ORIGIN,
  APP_SCHEME,
  contentSecurityPolicy,
  contentType,
  resolveAppPath,
} from './app-protocol.ts';
import { registerIpc } from './ipc.ts';
import { guardConnection } from './sql-guard.ts';
import { openStorage } from './storage.ts';
import { fileTokenStore } from './token-store.ts';
import { isAppFrame, isTrustedSender } from './trusted-sender.ts';

// Tests give each run its own data folder. First, before anything reads the user-data path: the
// single-instance lock below is keyed on it.
if (process.env.TDL_USER_DATA) app.setPath('userData', process.env.TDL_USER_DATA);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  start();
}

function start(): void {
  // needed in case process is undefined under Linux
  const platform = process.platform || os.platform();
  // Only dev builds accept the dev server as the app's page.
  const devServerUrl: string | undefined = import.meta.env.QUASAR_DEV
    ? import.meta.env.QUASAR_APP_URL
    : undefined;
  const serverUrl = import.meta.env.TDL_SERVER_URL || 'https://tdl.app';
  const csp = contentSecurityPolicy(serverUrl);

  let mainWindow: BrowserWindow | null = null;

  protocol.registerSchemesAsPrivileged([
    // `stream` lets audio play from the scheme (the task sounds).
    {
      scheme: APP_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ]);

  app.on('second-instance', () => {
    // The tests (which set TDL_USER_DATA) read this: a window's focus can't be observed reliably
    // on the virtual display they run on.
    if (process.env.TDL_USER_DATA) {
      const counter = globalThis as { tdlSecondInstances?: number };
      counter.tdlSecondInstances = (counter.tdlSecondInstances ?? 0) + 1;
    }
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  // If the database can't be opened, the app still starts: the window's database calls reject
  // `storage-unavailable`, and it shows the "couldn't start" page.
  const storage = openStorage(() =>
    nodeSqliteDriver(join(app.getPath('userData'), 'tdl-app.sqlite3'), { onOpen: guardConnection }),
  );
  if (storage.error !== undefined) console.error("Couldn't open the database:", storage.error);
  app.on('will-quit', () => {
    storage.close();
  });

  async function serveAppFile(request: Request): Promise<Response> {
    const headers = { 'content-security-policy': csp, 'x-content-type-options': 'nosniff' };
    const file = resolveAppPath(app.getAppPath(), request.url);
    if (file === null) return new Response('Not found', { status: 404, headers });
    try {
      const body = await readFile(file);
      return new Response(body, { headers: { ...headers, 'content-type': contentType(file) } });
    } catch {
      return new Response('Not found', { status: 404, headers });
    }
  }

  async function createWindow(): Promise<void> {
    const window = new BrowserWindow({
      icon: resolveElectronAssetsPath('icons/icon.png'), // Windows and Linux
      width: 1000,
      height: 600,
      useContentSize: true,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        // https://v2.quasar.dev/quasar-cli-vite/developing-electron-apps/electron-preload-script
        preload: path.join(import.meta.dirname, 'electron-preload.cjs'),
      },
    });
    mainWindow = window;
    window.on('closed', () => {
      if (mainWindow === window) mainWindow = null;
    });

    // The window never leaves the app; new windows are refused, and web links open in the system browser.
    window.webContents.on('will-navigate', (event, url) => {
      if (!isAppFrame(url, devServerUrl)) event.preventDefault();
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
      let protocolName = '';
      try {
        protocolName = new URL(url).protocol;
      } catch {
        // not a URL: nothing to open
      }
      if (protocolName === 'https:' || protocolName === 'http:') void shell.openExternal(url);
      return { action: 'deny' };
    });
    window.webContents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });
    // The page asks before closing while a change is held for Undo (useCloseWarning); Electron
    // shows no dialog of its own, so ask here. Leaving keeps the change, applied on the next start.
    window.webContents.on('will-prevent-unload', (event) => {
      const { closeWarning } = enUS;
      const choice = dialog.showMessageBoxSync(window, {
        type: 'question',
        buttons: [closeWarning.leave, closeWarning.stay],
        defaultId: 1,
        cancelId: 1,
        title: closeWarning.title,
        message: closeWarning.title,
        detail: closeWarning.message,
      });
      // Preventing the event ignores the page's beforeunload, so the window closes.
      if (choice === 0) event.preventDefault();
    });

    if (devServerUrl !== undefined) {
      await window.loadURL(devServerUrl);
    } else {
      await window.loadURL(`${APP_ORIGIN}/index.html`);
    }

    if (import.meta.env.QUASAR_DEBUG) {
      // if on DEV or Production with debug enabled
      window.webContents.openDevTools();
    } else {
      // we're on production; no access to devtools pls
      window.webContents.on('devtools-opened', () => {
        window.webContents.closeDevTools();
      });
    }
  }

  void app.whenReady().then(() => {
    // Nothing in the app needs a permission (camera, notifications, location, ...); Electron grants them by default.
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler(() => false);

    protocol.handle(APP_SCHEME, serveAppFile);

    registerIpc(ipcMain, {
      driver: storage.driver,
      token: fileTokenStore({
        file: join(app.getPath('userData'), 'session-token'),
        safeStorage,
        platform,
      }),
      isTrustedSender: (event) =>
        mainWindow !== null && isTrustedSender(event, mainWindow, devServerUrl),
    });

    void createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (platform !== 'darwin') {
      app.quit();
    }
  });
}
