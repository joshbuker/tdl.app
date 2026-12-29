import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  backgroundStyle,
  barColour,
  contentSurface,
  darkMode,
  PAGES,
  primaryColour,
  rootFontSize,
} from './appearance.ts';
import { contrast } from './test-contrast.ts';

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

describe('the Sass theme colours', () => {
  const sass = readFileSync(new URL('../css/quasar.variables.sass', import.meta.url), 'utf8');
  const variable = (name: string): string =>
    new RegExp(`^\\$${name}:\\s*(#[0-9a-f]{6})\\s*$`, 'im').exec(sass)?.[1] ?? '';
  const darkSurfaces = (): string[] => [
    variable('dark-page'),
    variable('dark'),
    '#000000',
    '#220000',
  ];

  test("the header's dark page colour is Quasar's dark page", () => {
    expect(variable('dark-page')).toBe(PAGES.dark);
  });

  test('filled buttons keep 4.5:1 with white text, and 3:1 against every dark surface', () => {
    const fill = variable('secondary');
    expect(contrast(fill, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    for (const surface of darkSurfaces()) {
      expect(contrast(fill, surface), surface).toBeGreaterThanOrEqual(3);
    }
  });

  test('the dark accent keeps 4.5:1 as text on every dark surface', () => {
    for (const surface of darkSurfaces()) {
      expect(contrast(primaryColour(true), surface), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  /** The colour a rule of app.css sets, from its last selector. */
  const colourOf = (selector: string): string => {
    const rule = css.slice(css.indexOf(`\n${selector} {`));
    return /color: (#[0-9a-f]{6})/.exec(rule.slice(0, rule.indexOf('}')))?.[1] ?? '';
  };
  /** Quasar's own red: the text's in the light theme, and the fill's of buttons and badges in both. */
  const red = '#c10015';

  test('red text keeps 4.5:1 in both themes, and white text on red fills', () => {
    expect(contrast(red, PAGES.light)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(red, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    for (const surface of darkSurfaces()) {
      expect(
        contrast(colourOf('.body--dark .text-negative'), surface),
        surface,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  test.each(['muted', 'text-changed'])('.%s keeps 4.5:1 as text in both themes', (name) => {
    expect(contrast(colourOf(`.${name}`), PAGES.light)).toBeGreaterThanOrEqual(4.5);
    for (const surface of darkSurfaces()) {
      expect(contrast(colourOf(`.body--dark .${name}`), surface), surface).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
