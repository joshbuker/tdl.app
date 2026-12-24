// Which day the week starts on: the user's setting, or the region's.
import type { Settings } from '@tdl/domain';

type WeekDay = 1 | 2 | 3 | 4 | 5 | 6 | 7;

// Regions whose weeks start on Sunday, for runtimes whose Intl has no week information. Most of
// the rest start on Monday (Saturday-start regions are rare enough to leave to Intl).
const SUNDAY_REGIONS = new Set([
  'US',
  'CA',
  'MX',
  'BR',
  'JP',
  'KR',
  'TW',
  'HK',
  'IL',
  'IN',
  'PH',
  'ZA',
  'AU',
  'AR',
  'CO',
  'PE',
  'VE',
  'SA',
  'TH',
]);

/** The region's first day from a built-in table: Sunday (7) for the regions above, else Monday. */
export function tableWeekStart(locale: string): WeekDay {
  const region = locale.split('-').find((part, i) => i > 0 && /^[A-Za-z]{2}$/.test(part));
  return region !== undefined && SUNDAY_REGIONS.has(region.toUpperCase()) ? 7 : 1;
}

interface WeekInfoLocale {
  getWeekInfo?: () => { firstDay: number };
  weekInfo?: { firstDay: number };
}

/** The first day of the week in the locale's region, 1 = Monday to 7 = Sunday. */
export function regionWeekStart(locale: string): WeekDay {
  try {
    const intl = new Intl.Locale(locale) as unknown as WeekInfoLocale;
    const firstDay = (intl.getWeekInfo?.() ?? intl.weekInfo)?.firstDay;
    if (firstDay !== undefined && Number.isInteger(firstDay) && firstDay >= 1 && firstDay <= 7) {
      return firstDay as WeekDay;
    }
  } catch {
    // Not a locale this runtime can read; the table decides.
  }
  return tableWeekStart(locale);
}

/** The first day of the week the setting means. */
export function weekStartOf(setting: Settings['weekStart'], locale: string): WeekDay {
  return setting === 'region' ? regionWeekStart(locale) : setting;
}
