import { describe, expect, test } from 'vitest';
import {
  backgroundStyle,
  barColour,
  contentSurface,
  darkMode,
  primaryColour,
  rootFontSize,
} from './appearance.ts';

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
    expect(backgroundStyle('default', true, photo)).toEqual(cleared);
  });

  test('the colours, from #3', () => {
    expect(backgroundStyle('black', true, photo)).toEqual({
      ...cleared,
      'background-color': '#000000',
    });
    expect(backgroundStyle('dark-red', true, photo)).toEqual({
      ...cleared,
      'background-color': '#220000',
    });
  });

  test('the photo covers the window and stays put', () => {
    expect(backgroundStyle('photo', true, photo)).toEqual({
      'background-color': '',
      'background-image': 'url("/assets/background.webp")',
      'background-size': 'cover',
      'background-position': 'center',
      'background-attachment': 'fixed',
    });
  });

  test('backgrounds show in the dark theme only: the light theme keeps its plain page', () => {
    for (const background of ['black', 'dark-red', 'photo'] as const) {
      expect(backgroundStyle(background, false, photo)).toEqual(cleared);
    }
  });
});

describe('contentSurface', () => {
  test('none in the light theme, which shows no background', () => {
    for (const background of ['default', 'black', 'dark-red', 'photo'] as const) {
      expect(contentSurface(background, false)).toBeNull();
    }
  });

  test("the dark theme's light text reads on its own page, black and dark red as they are", () => {
    expect(contentSurface('default', true)).toBeNull();
    expect(contentSurface('black', true)).toBeNull();
    expect(contentSurface('dark-red', true)).toBeNull();
  });

  test('the photo, light and dark in places, gets a nearly opaque dark surface', () => {
    expect(contentSurface('photo', true)).toBe('rgba(28, 28, 30, 0.96)');
  });
});

describe('barColour', () => {
  test("the light theme's header is its page's white", () => {
    for (const background of ['default', 'black', 'dark-red', 'photo'] as const) {
      expect(barColour(background, false)).toBe('#ffffff');
    }
  });

  test("the dark theme's header is the colour behind the content, opaque", () => {
    expect(barColour('default', true)).toBe('#1c1c1e');
    expect(barColour('black', true)).toBe('#000000');
    expect(barColour('dark-red', true)).toBe('#220000');
    expect(barColour('photo', true)).toBe('#1c1c1e');
  });
});

describe('primaryColour', () => {
  test("a blue that keeps 4.5:1 as text on each theme's page", () => {
    expect(primaryColour(false)).toBe('#0066cc');
    expect(primaryColour(true)).toBe('#2e90ff');
  });
});
