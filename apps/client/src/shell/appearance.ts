import type { Settings } from '@tdl/domain';

// How the appearance settings show: the theme as Quasar's dark mode, the text size as the root
// font size, and the background as the page body's style, with a surface behind the page's content
// where the theme's text wouldn't read on it. The `app` boot file and MainLayout apply them.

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
 * The body's background properties for a background. Every property is given, empty when unset,
 * so applying one clears what the one before set; 'default' leaves Quasar's background.
 */
export function backgroundStyle(
  background: Settings['background'],
  photoUrl: string,
): Record<string, string> {
  const style = {
    'background-color': '',
    'background-image': '',
    'background-size': '',
    'background-position': '',
    'background-attachment': '',
  };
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

/** Quasar's surfaces, nearly opaque, so the background shows through a little (as in #3). */
const SURFACES = { light: 'rgba(255, 255, 255, 0.92)', dark: 'rgba(29, 29, 29, 0.96)' };

/**
 * The colour behind the page's content, or null for none, so text keeps WCAG AA contrast on any
 * background. Quasar's light text (dark mode) reads on black and dark red; its dark text doesn't,
 * and neither reads everywhere on the photo, which has light and dark areas.
 */
export function contentSurface(background: Settings['background'], dark: boolean): string | null {
  if (background === 'default') return null;
  if (dark) return background === 'photo' ? SURFACES.dark : null;
  return SURFACES.light;
}
