const formats = new Map<string, Intl.ListFormat>();

/** The formatter of lists such as "Mon, Wed and Fri" in a locale. Kept, as making one is slow. */
export function listFormat(locale: string): Intl.ListFormat {
  let format = formats.get(locale);
  if (format === undefined) {
    format = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
    formats.set(locale, format);
  }
  return format;
}
