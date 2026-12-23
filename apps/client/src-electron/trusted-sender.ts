// Which frames may use the app's IPC, and which links leave it. No Electron import, so Vitest
// tests it with fakes.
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

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/**
 * The link to hand to the system's browser or mail app, in its parsed form, or null to open
 * nothing: only web and mail links leave the app, as notes' links are limited to (markdown.ts).
 */
export function externalLink(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return EXTERNAL_PROTOCOLS.has(parsed.protocol) ? parsed.href : null;
}
