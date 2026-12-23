import { describe, expect, test } from 'vitest';
import { externalLink, isAppFrame, isTrustedSender, type IpcEventLike } from './trusted-sender.ts';

describe('isAppFrame', () => {
  test('accepts the app scheme and host', () => {
    expect(isAppFrame('tdl://app/index.html')).toBe(true);
    expect(isAppFrame('tdl://app/')).toBe(true);
  });

  test('refuses other pages', () => {
    expect(isAppFrame('https://evil.example/')).toBe(false);
    expect(isAppFrame(undefined)).toBe(false);
    expect(isAppFrame('tdl://app.evil/')).toBe(false);
    expect(isAppFrame('tdl://app')).toBe(false);
  });

  test('accepts the dev server only when given', () => {
    expect(isAppFrame('http://localhost:9000/')).toBe(false);
    expect(isAppFrame('http://localhost:9000/#/login', 'http://localhost:9000')).toBe(true);
    expect(isAppFrame('http://localhost:9000.evil.example/', 'http://localhost:9000')).toBe(false);
    expect(isAppFrame('http://localhost:9001/', 'http://localhost:9000')).toBe(false);
  });
});

describe('isTrustedSender', () => {
  const mainFrame = { url: 'tdl://app/index.html' };
  const webContents = { mainFrame };
  const window = { webContents };
  const event = (overrides: Partial<IpcEventLike> = {}): IpcEventLike => ({
    sender: webContents,
    senderFrame: mainFrame,
    ...overrides,
  });

  test("accepts the window's main frame at tdl://app/", () => {
    expect(isTrustedSender(event(), window)).toBe(true);
  });

  test('refuses an iframe, even at tdl://app/', () => {
    expect(isTrustedSender(event({ senderFrame: { url: 'tdl://app/index.html' } }), window)).toBe(
      false,
    );
  });

  test('refuses a different webContents', () => {
    expect(isTrustedSender(event({ sender: { mainFrame } }), window)).toBe(false);
  });

  test('refuses the main frame steered to another page', () => {
    // The same webContents and main frame as the window, so only the URL check can refuse it.
    const steered = { url: 'https://evil.example/' };
    const wc = { mainFrame: steered };
    expect(isTrustedSender({ sender: wc, senderFrame: steered }, { webContents: wc })).toBe(false);
    steered.url = 'tdl://app/index.html';
    expect(isTrustedSender({ sender: wc, senderFrame: steered }, { webContents: wc })).toBe(true);
  });

  test('refuses a destroyed frame', () => {
    expect(isTrustedSender(event({ senderFrame: null }), window)).toBe(false);
  });

  test('refuses the dev server unless its URL is given', () => {
    const dev = { url: 'http://localhost:9000/' };
    const devWindow = { webContents: { mainFrame: dev } };
    const devEvent = { sender: devWindow.webContents, senderFrame: dev };
    expect(isTrustedSender(devEvent, devWindow)).toBe(false);
    expect(isTrustedSender(devEvent, devWindow, 'http://localhost:9000')).toBe(true);
  });
});

describe('externalLink', () => {
  test('opens web and mail links in the system’s own apps, as parsed', () => {
    expect(externalLink('https://example.com')).toBe('https://example.com/');
    expect(externalLink('http://example.com/a')).toBe('http://example.com/a');
    expect(externalLink('mailto:a@b.co')).toBe('mailto:a@b.co');
  });

  test('opens nothing else', () => {
    for (const url of [
      'javascript:alert(1)',
      'file:///etc/passwd',
      'data:text/html,x',
      'tdl://app/index.html',
      'smb://host/share',
      'not a url',
    ]) {
      expect(externalLink(url), url).toBeNull();
    }
  });
});
