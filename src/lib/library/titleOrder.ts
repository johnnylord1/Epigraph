// localeCompare builds a collator on every call when it is given options, which costs more than the
// rest of a library sort. One shared collator gives the same order.
const titleCollator = new Intl.Collator(undefined, { sensitivity: "base" });

/** Case- and accent-insensitive title order, for the A-Z sorts and their ties. */
export const compareTitles: (left: string, right: string) => number = titleCollator.compare;
