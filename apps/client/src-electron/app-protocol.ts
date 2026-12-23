// The desktop window's private origin, tdl://app, and which files it serves. No Electron import,
// so Vitest tests it directly; electron-main.ts registers the scheme and calls these.
import { extname, isAbsolute, join, relative } from 'node:path';

export const APP_SCHEME = 'tdl';
export const APP_HOST = 'app';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

const PREFIX = `${APP_ORIGIN}/`;
const UI_FILES = new Set(['index.html', 'favicon.ico']);
const UI_DIRECTORIES = new Set(['assets', 'icons']);

/**
 * The file a `tdl://app` URL serves, from the raw URL as the protocol handler receives it, or null
 * for anything but the UI's own files (`index.html`, `favicon.ico`, `assets/`, `icons/`): another
 * host, the main process's files, and any path whose decoded form has `.`, `..` or empty segments,
 * backslashes or NUL, or resolves outside `root`.
 */
export function resolveAppPath(root: string, url: string): string | null {
  if (!url.startsWith(PREFIX)) return null;
  const rawPath = url.slice(PREFIX.length).split(/[?#]/, 1)[0] ?? '';
  if (rawPath === '') return join(root, 'index.html');

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.includes('\\') || decoded.includes('\0')) return null;

  const segments = decoded.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..'))
    return null;
  const [first] = segments;
  const allowed =
    segments.length === 1
      ? UI_FILES.has(decoded)
      : first !== undefined && UI_DIRECTORIES.has(first);
  if (!allowed) return null;

  const path = join(root, ...segments);
  const inside = relative(root, path);
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) return null;
  return path;
}

/** The Content Security Policy on every `tdl://app` response: only the app's own files run, and it talks only to its server. */
export function contentSecurityPolicy(serverUrl: string): string {
  const server = new URL(serverUrl);
  const socket = `${server.protocol === 'https:' ? 'wss:' : 'ws:'}//${server.host}`;
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src 'self' ${server.origin} ${socket}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
  ].join('; ');
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/** The `Content-Type` for a UI file; anything unexpected gets one no browser runs. */
export function contentType(path: string): string {
  return TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}
