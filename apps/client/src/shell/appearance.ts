import type { Settings } from '@tdl/domain';

// How the appearance settings show: the theme as Quasar's dark mode, the text size as the root
// font size, and the background as the page body's style. The `app` boot file applies them.

/** The theme as Quasar's `Dark.set` takes it: 'auto' follows the device. */
export function darkMode(theme: Settings['theme']): boolean | 'auto' {
  if (theme === 'device') return 'auto';
  return theme === 'dark';
}

/** The root font size: the device's text size, scaled. Sizes in rem follow it, the body's text included (see app.css). */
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
