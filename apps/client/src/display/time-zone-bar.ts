// The switch bar's wording: the device's zone differs from the account's (Time zone spec).
import { cityOf } from './time-zones.ts';

/** The offer's text as an i18n key with its parameters: zones by city, as Intl has no exemplar-city option. */
export function timeZoneBarText(
  accountZone: string,
  deviceZone: string,
): { key: 'timeZone.offer'; params: { device: string; account: string } } {
  return {
    key: 'timeZone.offer',
    params: { device: cityOf(deviceZone), account: cityOf(accountZone) },
  };
}

/** The notice for an account zone this device doesn't know, naming the zone dates follow instead. */
export function timeZoneOutOfDateText(deviceZone: string): {
  key: 'timeZone.outOfDate';
  params: { zone: string };
} {
  return { key: 'timeZone.outOfDate', params: { zone: cityOf(deviceZone) } };
}
