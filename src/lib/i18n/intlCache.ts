/**
 * Building an Intl formatter costs far more than using one (about 1 ms on a slow computer), and lists asked for a
 * new one per row. Each combination of locale and options is built once and kept.
 */
const formatters = new Map<string, unknown>();

function cached<Formatter>(kind: string, locale: string | undefined, options: object | undefined, build: () => Formatter): Formatter {
  const key = `${kind}|${locale ?? ""}|${options ? JSON.stringify(options) : ""}`;
  let formatter = formatters.get(key) as Formatter | undefined;
  if (!formatter) {
    formatter = build();
    formatters.set(key, formatter);
  }
  return formatter;
}

/** A date formatter keeps the time zone it was built in, so moving to another one asks for a new formatter. */
export function dateFormatter(locale: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return cached(`date${new Date().getTimezoneOffset()}`, locale, options, () => new Intl.DateTimeFormat(locale, options));
}

export function numberFormatter(locale: string | undefined, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  return cached("number", locale, options, () => new Intl.NumberFormat(locale, options));
}

export function listFormatter(locale: string, options: Intl.ListFormatOptions): Intl.ListFormat {
  return cached("list", locale, options, () => new Intl.ListFormat(locale, options));
}

export function relativeTimeFormatter(locale: string, options: Intl.RelativeTimeFormatOptions): Intl.RelativeTimeFormat {
  return cached("relative", locale, options, () => new Intl.RelativeTimeFormat(locale, options));
}

export function displayNames(locale: string, type: Intl.DisplayNamesType): Intl.DisplayNames {
  return cached(`names-${type}`, locale, undefined, () => new Intl.DisplayNames([locale], { type }));
}
