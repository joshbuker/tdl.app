import { describe, expect, test } from 'vitest';
import { backgroundStyle, darkMode, rootFontSize } from './appearance.ts';

describe('darkMode', () => {
  test("following the device is Quasar's 'auto'", () => {
    expect(darkMode('device')).toBe('auto');
  });

  test('light and dark are fixed', () => {
    expect(darkMode('light')).toBe(false);
    expect(darkMode('dark')).toBe(true);
  });
});

describe('rootFontSize', () => {
  test("scales the device's text size as a percentage", () => {
    expect(rootFontSize(1.25)).toBe('125%');
    expect(rootFontSize(1)).toBe('100%');
    expect(rootFontSize(0.9)).toBe('90%');
  });

  test('has no rounding noise', () => {
    expect(rootFontSize(1.1)).toBe('110%');
  });
});

describe('backgroundStyle', () => {
  const photo = '/assets/background.webp';
  const cleared = {
    'background-color': '',
    'background-image': '',
    'background-size': '',
    'background-position': '',
    'background-attachment': '',
  };

  test("the default leaves Quasar's background, clearing any chosen before", () => {
    expect(backgroundStyle('default', photo)).toEqual(cleared);
  });

  test('the colours, from #3', () => {
    expect(backgroundStyle('black', photo)).toEqual({ ...cleared, 'background-color': '#000000' });
    expect(backgroundStyle('dark-red', photo)).toEqual({
      ...cleared,
      'background-color': '#220000',
    });
  });

  test('the photo covers the window and stays put', () => {
    expect(backgroundStyle('photo', photo)).toEqual({
      'background-color': '',
      'background-image': 'url("/assets/background.webp")',
      'background-size': 'cover',
      'background-position': 'center',
      'background-attachment': 'fixed',
    });
  });
});
