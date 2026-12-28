import { describe, expect, test } from 'vitest';
import { deviceInfo } from './device-info.ts';

describe('deviceInfo', () => {
  const firefoxOnLinux = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
  const chromeOnAndroid =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
  const edgeOnWindows =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0';
  const safariOnIphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const electronOnMac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) tdl-client/0.0.1 Chrome/140.0.0.0 Electron/45.4.1 Safari/537.36';

  test('a browser names itself and its system', () => {
    const browser = (name: string, os: string) => ({ kind: 'browser', browser: name, os });
    expect(deviceInfo('web', firefoxOnLinux)).toEqual(browser('Firefox', 'Linux'));
    expect(deviceInfo('web', chromeOnAndroid)).toEqual(browser('Chrome', 'Android'));
    expect(deviceInfo('web', edgeOnWindows)).toEqual(browser('Edge', 'Windows'));
    expect(deviceInfo('web', safariOnIphone)).toEqual(browser('Safari', 'iOS'));
  });

  test('the desktop and Android apps give their platform', () => {
    expect(deviceInfo('electron', electronOnMac)).toEqual({ kind: 'desktop', os: 'macOS' });
    expect(deviceInfo('capacitor', chromeOnAndroid)).toEqual({ kind: 'android' });
  });

  test("null for a browser or system it doesn't know", () => {
    expect(deviceInfo('web', 'curl/8.0')).toBeNull();
    expect(deviceInfo('electron', 'curl/8.0')).toBeNull();
  });
});
