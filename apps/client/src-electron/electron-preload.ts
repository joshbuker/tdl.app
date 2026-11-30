/**
 * Exposes `window.tdl` (typed by `TdlBridge`) to the window, one method per IPC channel. The main
 * process checks every call: the sender, the arguments' shapes and the SQL (see ipc.ts).
 *
 * The preload runs sandboxed: it imports only `electron` and the channel names, nothing from
 * node_modules and no Node APIs. Quasar's `quasarRuntime` isn't exposed: the UI doesn't use it, and
 * its IPC channels have no sender check and reveal the install path.
 *
 * https://www.electronjs.org/docs/latest/tutorial/tutorial-preload
 */

import { contextBridge, ipcRenderer } from 'electron';
import type { TdlBridge } from '../src/platform/electron/bridge.ts';
import { IPC } from './ipc-channels.ts';

const tdl: TdlBridge = {
  db: {
    exec: (sql, params, method) =>
      ipcRenderer.invoke(IPC.dbExec, sql, params, method) as Promise<{ rows: unknown[] }>,
    batch: (queries) => ipcRenderer.invoke(IPC.dbBatch, queries) as Promise<{ rows: unknown[] }[]>,
  },
  token: {
    load: () => ipcRenderer.invoke(IPC.tokenLoad) as Promise<string | null>,
    save: async (token) => {
      await ipcRenderer.invoke(IPC.tokenSave, token);
    },
  },
};

contextBridge.exposeInMainWorld('tdl', tdl);
