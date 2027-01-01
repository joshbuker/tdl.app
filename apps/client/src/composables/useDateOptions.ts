import { computed, type ComputedRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { hour12Of, type DateTextOptions } from '../display/date-text.ts';
import { useSettings } from './useApp.ts';

/** How a page's dates read, in the account's zone; `today` is the page's. */
export function useDateOptions(today: () => Temporal.PlainDate): ComputedRef<DateTextOptions> {
  const { locale } = useI18n();
  const settings = useSettings();
  return computed(() => ({
    locale: locale.value,
    timeZone: settings.value.timeZone,
    hour12: hour12Of(settings.value.timeFormat),
    today: today(),
  }));
}
