// Which frames may use the app's IPC. No Electron import, so Vitest tests it with fakes.
import { APP_ORIGIN } from './app-protocol.ts';

/** The parts of Electron's IPC event the sender check reads. */
export interface IpcEventLike {
  sender: unknown;
  senderFrame: { url: string } | null;
}

/** The parts of a window's `webContents` the sender check reads. */
export interface WebContentsLike {
  mainFrame: unknown;
}

/**
 * Whether a URL is one of the app's pages: `tdl://app/…`, or, only when `devServerUrl` is given
 * (dev builds), a page on the dev server's origin.
 */
export function isAppFrame(url: string | undefined, devServerUrl?: string): boolean {
  if (url === undefined) return false;
  if (url.startsWith(`${APP_ORIGIN}/`)) return true;
  if (devServerUrl === undefined) return false;
  return url.startsWith(`${new URL(devServerUrl).origin}/`);
}

/** Whether an IPC message comes from the window's main frame while it shows the app. */
export function isTrustedSender(
  event: IpcEventLike,
  window: { webContents: WebContentsLike },
  devServerUrl?: string,
): boolean {
  const frame = event.senderFrame;
  return (
    event.sender === window.webContents &&
    frame !== null &&
    frame === window.webContents.mainFrame &&
    isAppFrame(frame.url, devServerUrl)
  );
}
