import type { Settings } from '@tdl/domain';

// How the appearance settings show: the theme as Quasar's dark mode and accent colour, the text size
// as the root font size, and the background as the page body's style (in the dark theme only), with a
// surface behind the page's content where the theme's text wouldn't read on it, and the header in the
// colour behind the content. The `app` boot file and MainLayout apply them.

/** The theme as Quasar's `Dark.set` takes it: 'auto' follows the device. */
export function darkMode(theme: Settings['theme']): boolean | 'auto' {
  if (theme === 'device') return 'auto';
  return theme === 'dark';
}

/** The root font size: the device's text size, scaled. Sizes in rem follow it, Quasar's text included (see css/quasar.variables.sass). */
export function rootFontSize(scale: Settings['textScale']): string {
  return `${String(Math.round(scale * 100))}%`;
}

/** The built-in colours, from #3. */
const COLOURS: Record<'black' | 'dark-red', string> = { black: '#000000', 'dark-red': '#220000' };

/**
 * The pages' own colours: Quasar's light page, and the dark page, which must equal `$dark-page` in
 * css/quasar.variables.sass (Sass can't import this file; appearance.test.ts pins the two equal).
 */
export const PAGES = { light: '#ffffff', dark: '#1c1c1e' };

/**
 * The body's background properties for a background. Backgrounds show in the dark theme only, as
 * in #3, so the light theme keeps its plain page. Every property is given, empty when unset, so
 * applying one clears what the one before set; 'default' leaves Quasar's background.
 */
export function backgroundStyle(
  background: Settings['background'],
  dark: boolean,
  photoUrl: string,
): Record<string, string> {
  const style = {
    'background-color': '',
    'background-image': '',
    'background-size': '',
    'background-position': '',
    'background-attachment': '',
  };
  if (!dark) return style;
  if (background === 'black' || background === 'dark-red') {
    return { ...style, 'background-color': COLOURS[background] };
  }
  if (background === 'photo') {
    return {
      ...style,
      'background-image': `url(${JSON.stringify(photoUrl)})`,
      'background-size': 'cover',
      'background-position': 'center',
      'background-attachment': 'fixed',
    };
  }
  return style;
}

/** The dark page, nearly opaque, so the photo shows through a little (as in #3). */
const PHOTO_SURFACE = 'rgba(28, 28, 30, 0.96)';

/**
 * The colour behind the page's content, or null for none, so text keeps WCAG AA contrast on any
 * background. The dark theme's light text reads on black and dark red; not everywhere on the
 * photo, which has light and dark areas. The light theme shows no background.
 */
export function contentSurface(background: Settings['background'], dark: boolean): string | null {
  return dark && background === 'photo' ? PHOTO_SURFACE : null;
}

/**
 * The header's and tab bar's colour: the colour behind the content, so they read as part of the
 * page rather than a coloured bar, and opaque, since the page scrolls beneath them.
 */
export function barColour(background: Settings['background'], dark: boolean): string {
  if (!dark) return PAGES.light;
  if (background === 'black' || background === 'dark-red') return COLOURS[background];
  return PAGES.dark;
}

/**
 * The accent colour (Quasar's `primary`) for each theme: the wireframes' blue, adjusted so it keeps
 * 4.5:1 as text on the theme's page and surfaces. White text on it wouldn't in the dark theme, so
 * filled buttons use `secondary` (css/quasar.variables.sass), which keeps 4.5:1 with white text.
 */
export function primaryColour(dark: boolean): string {
  return dark ? '#2e90ff' : '#0066cc';
}
