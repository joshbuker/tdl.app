// The time zones Settings offers: each with a name to search for and its offset right now.

export interface ZoneOption {
  id: string;
  /** "Paris (Europe/Paris)"; UTC is just "UTC". */
  label: string;
  /** The UTC offset in force at the time given, "+01:00". */
  offset: string;
}

/** The city of a zone ID, the part after the last "/" with spaces for underscores: "Sao Paulo". UTC is "UTC". */
export function cityOf(id: string): string {
  return (id.split('/').pop() ?? id).replaceAll('_', ' ');
}

/** The city of a zone ID, with its ID after it: "Sao Paulo (America/Sao_Paulo)". */
function labelOf(id: string): string {
  if (id === 'UTC') return id;
  return `${cityOf(id)} (${id})`;
}

/** What a chosen zone shows in its field, where the full label may not fit: "Rio Gallegos (UTC-03:00)". */
export function shortLabel(option: ZoneOption): string {
  if (option.id === 'UTC') return 'UTC';
  return `${cityOf(option.id)} (UTC${option.offset})`;
}

function optionFor(id: string, now: Temporal.Instant): ZoneOption | null {
  try {
    const zoned = now.toZonedDateTimeISO(id);
    return { id, label: labelOf(id), offset: zoned.offset };
  } catch {
    return null;
  }
}

function byOffsetThenLabel(locale: string): (a: ZoneOption, b: ZoneOption) => number {
  const collator = new Intl.Collator(locale);
  const minutes = (o: ZoneOption): number => {
    const sign = o.offset.startsWith('-') ? -1 : 1;
    const [h = '0', m = '0'] = o.offset.slice(1).split(':');
    return sign * (Number(h) * 60 + Number(m));
  };
  return (a, b) => minutes(a) - minutes(b) || collator.compare(a.label, b.label);
}

/** The zones this device knows plus UTC, by offset at `now`, then by label. */
export function zoneOptions(locale: string, now: Temporal.Instant): ZoneOption[] {
  const ids = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);
  return [...ids].flatMap((id) => optionFor(id, now) ?? []).sort(byOffsetThenLabel(locale));
}

/** The options with the zone `id` among them: a stored zone this device lists under another name is added. */
export function withZone(
  options: ZoneOption[],
  id: string,
  locale: string,
  now: Temporal.Instant,
): ZoneOption[] {
  if (options.some((o) => o.id === id)) return options;
  const added = optionFor(id, now);
  return added === null ? options : [...options, added].sort(byOffsetThenLabel(locale));
}

/** Lower case, no accents, underscores as spaces: what a query and a name are compared as. */
function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('_', ' ');
}

/** The options whose city, region or ID contains the query, ignoring case and accents. */
export function filterZones(options: ZoneOption[], query: string): ZoneOption[] {
  const wanted = plain(query.trim());
  if (wanted === '') return options;
  return options.filter((o) => plain(`${o.label} ${o.id}`).includes(wanted));
}
