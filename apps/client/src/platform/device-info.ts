import type { DeviceInfo } from '@tdl/domain';
import type { AppMode } from './select.ts';

// Checked in order: Edge and Opera also say Chrome, Chrome also says Safari, Android also says Linux.
const BROWSERS: readonly [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const SYSTEMS: readonly [RegExp, string][] = [
  [/Android/, 'Android'],
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'ChromeOS'],
  [/Macintosh|Mac OS X/, 'macOS'],
  [/Linux/, 'Linux'],
];

const firstMatch = (table: readonly [RegExp, string][], text: string): string | null =>
  table.find(([pattern]) => pattern.test(text))?.[1] ?? null;

/** What this device is: the browser and system, or the app's platform. Null if it can't tell. */
export function deviceInfo(mode: AppMode, userAgent: string): DeviceInfo | null {
  if (mode === 'capacitor') return { kind: 'android' };
  const os = firstMatch(SYSTEMS, userAgent);
  if (os === null) return null;
  if (mode === 'electron') return { kind: 'desktop', os };
  const browser = firstMatch(BROWSERS, userAgent);
  return browser === null ? null : { kind: 'browser', browser, os };
}
