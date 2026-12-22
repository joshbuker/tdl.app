import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { APP_ORIGIN, contentSecurityPolicy, contentType, resolveAppPath } from './app-protocol.ts';

const root = join('/opt', 'tdl-app');

describe('resolveAppPath', () => {
  test('the app root resolves to index.html', () => {
    expect(resolveAppPath(root, 'tdl://app/')).toBe(join(root, 'index.html'));
  });

  test("the UI's files resolve inside the root", () => {
    expect(resolveAppPath(root, 'tdl://app/index.html')).toBe(join(root, 'index.html'));
    expect(resolveAppPath(root, 'tdl://app/favicon.ico')).toBe(join(root, 'favicon.ico'));
    expect(resolveAppPath(root, 'tdl://app/assets/app.js')).toBe(join(root, 'assets', 'app.js'));
    expect(resolveAppPath(root, 'tdl://app/icons/favicon-32x32.png')).toBe(
      join(root, 'icons', 'favicon-32x32.png'),
    );
  });

  test('a query or fragment is ignored', () => {
    expect(resolveAppPath(root, 'tdl://app/assets/app.js?v=1#x')).toBe(
      join(root, 'assets', 'app.js'),
    );
  });

  test.each([
    'tdl://app/../../etc/passwd',
    'tdl://app/%2e%2e/%2e%2e/etc/passwd',
    'tdl://app/assets%2F..%2F..%2Fx',
    'tdl://app/assets/../electron-main.js',
    'tdl://app/assets/%2e%2e/electron-main.js',
    'tdl://app/assets/..%5Celectron-main.js',
    'tdl://app/assets/x%00.js',
    'tdl://app/assets/%zz',
    'tdl://app/assets/',
    'tdl://app/assets//app.js',
    'tdl://app/electron-main.js',
    'tdl://app/electron-preload.cjs',
    'tdl://app/package.json',
    'tdl://app/pnpm-workspace.yaml',
    'tdl://app/electron-assets/icons/icon.png',
    'tdl://other/index.html',
    'tdl://app.evil/index.html',
    'https://app/index.html',
  ])('%s gives null', (url) => {
    expect(resolveAppPath(root, url)).toBeNull();
  });
});

describe('contentSecurityPolicy', () => {
  test('lets the page connect to its own origin and a local server, over HTTP and WebSocket', () => {
    const csp = contentSecurityPolicy('http://localhost:3000');
    expect(csp).toContain("connect-src 'self' http://localhost:3000 ws://localhost:3000;");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("style-src 'self';");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'none'");
  });

  test('uses wss: for an https: server, and only its origin', () => {
    expect(contentSecurityPolicy('https://tdl.app/some/path')).toContain(
      "connect-src 'self' https://tdl.app wss://tdl.app;",
    );
  });
});

describe('contentType', () => {
  test('gives the types the UI needs, and a type nothing runs for anything else', () => {
    expect(contentType('/x/index.html')).toBe('text/html; charset=utf-8');
    expect(contentType('/x/assets/a.js')).toBe('text/javascript; charset=utf-8');
    expect(contentType('/x/assets/a.css')).toBe('text/css; charset=utf-8');
    expect(contentType('/x/assets/f.woff2')).toBe('font/woff2');
    expect(contentType('/x/assets/background.webp')).toBe('image/webp');
    expect(contentType('/x/assets/task-checked.wav')).toBe('audio/wav');
    expect(contentType('/x/assets/thing.bin')).toBe('application/octet-stream');
  });
});

test('the app origin', () => {
  expect(APP_ORIGIN).toBe('tdl://app');
});
