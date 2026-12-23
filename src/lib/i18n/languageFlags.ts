import { displayNames } from "./intlCache";

// Generated artwork: simplified national flags drawn on a 24x24 square, shown as 12px discs beside a
// source's name (browse-search.html and sources.html). Small on purpose: at that size only the colours and
// the main shape read, so emblems are reduced to a mark or left out.
export const FLAG_ART: Record<string, string> = {
  jp: '<rect width="24" height="24" fill="#fff"/><circle cx="12" cy="12" r="7.2" fill="#bc002d"/>',
  kr: '<rect width="24" height="24" fill="#fff"/><g transform="rotate(33.7 12 12)"><path d="M6 12a6 6 0 0 1 12 0z" fill="#cd2e3a"/><path d="M6 12a6 6 0 0 0 12 0z" fill="#0047a0"/><circle cx="9" cy="12" r="3" fill="#cd2e3a"/><circle cx="15" cy="12" r="3" fill="#0047a0"/></g><g transform="rotate(-146.3 12 12)"><rect x="19.20" y="9.6" width="0.95" height="4.8" fill="#000"/><rect x="20.70" y="9.6" width="0.95" height="4.8" fill="#000"/><rect x="22.20" y="9.6" width="0.95" height="4.8" fill="#000"/></g><g transform="rotate(-33.7 12 12)"><rect x="19.20" y="9.6" width="0.95" height="2.1" fill="#000"/><rect x="19.20" y="12.3" width="0.95" height="2.1" fill="#000"/><rect x="20.70" y="9.6" width="0.95" height="4.8" fill="#000"/><rect x="22.20" y="9.6" width="0.95" height="2.1" fill="#000"/><rect x="22.20" y="12.3" width="0.95" height="2.1" fill="#000"/></g><g transform="rotate(146.3 12 12)"><rect x="19.20" y="9.6" width="0.95" height="4.8" fill="#000"/><rect x="20.70" y="9.6" width="0.95" height="2.1" fill="#000"/><rect x="20.70" y="12.3" width="0.95" height="2.1" fill="#000"/><rect x="22.20" y="9.6" width="0.95" height="4.8" fill="#000"/></g><g transform="rotate(33.7 12 12)"><rect x="19.20" y="9.6" width="0.95" height="2.1" fill="#000"/><rect x="19.20" y="12.3" width="0.95" height="2.1" fill="#000"/><rect x="20.70" y="9.6" width="0.95" height="2.1" fill="#000"/><rect x="20.70" y="12.3" width="0.95" height="2.1" fill="#000"/><rect x="22.20" y="9.6" width="0.95" height="2.1" fill="#000"/><rect x="22.20" y="12.3" width="0.95" height="2.1" fill="#000"/></g>',
  cn: '<rect width="24" height="24" fill="#ee1c25"/><polygon points="8.00,5.40 8.81,7.89 11.42,7.89 9.31,9.42 10.12,11.91 8.00,10.38 5.88,11.91 6.69,9.42 4.58,7.89 7.19,7.89" fill="#ffde00"/><polygon points="13.20,3.76 13.02,4.61 13.77,5.05 12.91,5.14 12.73,5.99 12.37,5.20 11.50,5.29 12.15,4.70 11.80,3.91 12.55,4.34" fill="#ffde00"/><polygon points="14.81,6.22 14.93,7.08 15.79,7.23 15.00,7.62 15.13,8.48 14.52,7.85 13.74,8.23 14.15,7.46 13.54,6.84 14.40,6.99" fill="#ffde00"/><polygon points="14.39,9.42 14.80,10.19 15.66,10.04 15.05,10.66 15.46,11.43 14.68,11.05 14.07,11.68 14.20,10.82 13.41,10.43 14.27,10.28" fill="#ffde00"/><polygon points="12.00,12.16 12.65,12.74 13.40,12.31 13.05,13.10 13.70,13.69 12.83,13.60 12.47,14.39 12.29,13.54 11.43,13.45 12.18,13.01" fill="#ffde00"/>',
  gb: '<rect width="24" height="24" fill="#012169"/><path d="M0 0L24 24M24 0L0 24" stroke="#fff" stroke-width="4.8"/><path d="M0 0L24 24M24 0L0 24" stroke="#c8102e" stroke-width="1.6"/><path d="M12 0v24M0 12h24" stroke="#fff" stroke-width="8"/><path d="M12 0v24M0 12h24" stroke="#c8102e" stroke-width="4.8"/>',
  us: '<rect width="24" height="24" fill="#fff"/><rect y="0.00" width="24" height="1.85" fill="#b22234"/><rect y="3.69" width="24" height="1.85" fill="#b22234"/><rect y="7.38" width="24" height="1.85" fill="#b22234"/><rect y="11.08" width="24" height="1.85" fill="#b22234"/><rect y="14.77" width="24" height="1.85" fill="#b22234"/><rect y="18.46" width="24" height="1.85" fill="#b22234"/><rect y="22.15" width="24" height="1.85" fill="#b22234"/><rect width="12" height="12.92" fill="#3c3b6e"/><circle cx="2.60" cy="2.40" r="0.45" fill="#fff"/><circle cx="4.70" cy="2.40" r="0.45" fill="#fff"/><circle cx="6.80" cy="2.40" r="0.45" fill="#fff"/><circle cx="8.90" cy="2.40" r="0.45" fill="#fff"/><circle cx="11.00" cy="2.40" r="0.45" fill="#fff"/><circle cx="3.65" cy="4.15" r="0.45" fill="#fff"/><circle cx="5.75" cy="4.15" r="0.45" fill="#fff"/><circle cx="7.85" cy="4.15" r="0.45" fill="#fff"/><circle cx="9.95" cy="4.15" r="0.45" fill="#fff"/><circle cx="2.60" cy="5.90" r="0.45" fill="#fff"/><circle cx="4.70" cy="5.90" r="0.45" fill="#fff"/><circle cx="6.80" cy="5.90" r="0.45" fill="#fff"/><circle cx="8.90" cy="5.90" r="0.45" fill="#fff"/><circle cx="11.00" cy="5.90" r="0.45" fill="#fff"/><circle cx="3.65" cy="7.65" r="0.45" fill="#fff"/><circle cx="5.75" cy="7.65" r="0.45" fill="#fff"/><circle cx="7.85" cy="7.65" r="0.45" fill="#fff"/><circle cx="9.95" cy="7.65" r="0.45" fill="#fff"/><circle cx="2.60" cy="9.40" r="0.45" fill="#fff"/><circle cx="4.70" cy="9.40" r="0.45" fill="#fff"/><circle cx="6.80" cy="9.40" r="0.45" fill="#fff"/><circle cx="8.90" cy="9.40" r="0.45" fill="#fff"/><circle cx="11.00" cy="9.40" r="0.45" fill="#fff"/><circle cx="3.65" cy="11.15" r="0.45" fill="#fff"/><circle cx="5.75" cy="11.15" r="0.45" fill="#fff"/><circle cx="7.85" cy="11.15" r="0.45" fill="#fff"/><circle cx="9.95" cy="11.15" r="0.45" fill="#fff"/><circle cx="2.60" cy="12.90" r="0.45" fill="#fff"/><circle cx="4.70" cy="12.90" r="0.45" fill="#fff"/><circle cx="6.80" cy="12.90" r="0.45" fill="#fff"/><circle cx="8.90" cy="12.90" r="0.45" fill="#fff"/><circle cx="11.00" cy="12.90" r="0.45" fill="#fff"/>',
  br: '<rect width="24" height="24" fill="#009b3a"/><path d="M12 3.6L22.4 12L12 20.4L1.6 12z" fill="#fedf00"/><circle cx="12" cy="12" r="5" fill="#002776"/><path d="M7.2 10.9a9 9 0 0 1 9.7 2.6" fill="none" stroke="#fff" stroke-width="0.9"/>',
  pt: '<rect width="24" height="24" fill="#ff0000"/><rect width="9.6" height="24" fill="#006600"/><circle cx="9.6" cy="12" r="4.2" fill="none" stroke="#ffcc00" stroke-width="1.3"/><path d="M7.8 9.6h3.6v3.6a1.8 1.8 0 0 1-3.6 0z" fill="#fff" stroke="#ff0000" stroke-width="0.7"/>',
  es: '<rect y="0.00" width="24" height="6.00" fill="#aa151b"/><rect y="6.00" width="24" height="12.00" fill="#f1bf00"/><rect y="18.00" width="24" height="6.00" fill="#aa151b"/>',
  mx: '<rect x="0.00" width="8.00" height="24" fill="#006847"/><rect x="8.00" width="8.00" height="24" fill="#fff"/><rect x="16.00" width="8.00" height="24" fill="#ce1126"/><circle cx="12" cy="12" r="2.3" fill="#8c6b2f"/>',
  fr: '<rect x="0.00" width="8.00" height="24" fill="#002654"/><rect x="8.00" width="8.00" height="24" fill="#fff"/><rect x="16.00" width="8.00" height="24" fill="#ce1126"/>',
  it: '<rect x="0.00" width="8.00" height="24" fill="#009246"/><rect x="8.00" width="8.00" height="24" fill="#fff"/><rect x="16.00" width="8.00" height="24" fill="#ce2b37"/>',
  de: '<rect y="0.00" width="24" height="8.00" fill="#000"/><rect y="8.00" width="24" height="8.00" fill="#dd0000"/><rect y="16.00" width="24" height="8.00" fill="#ffce00"/>',
  ru: '<rect y="0.00" width="24" height="8.00" fill="#fff"/><rect y="8.00" width="24" height="8.00" fill="#0039a6"/><rect y="16.00" width="24" height="8.00" fill="#d52b1e"/>',
  id: '<rect y="0.00" width="24" height="12.00" fill="#ce1126"/><rect y="12.00" width="24" height="12.00" fill="#fff"/>',
  pl: '<rect y="0.00" width="24" height="12.00" fill="#fff"/><rect y="12.00" width="24" height="12.00" fill="#dc143c"/>',
  ua: '<rect y="0.00" width="24" height="12.00" fill="#0057b7"/><rect y="12.00" width="24" height="12.00" fill="#ffd700"/>',
  nl: '<rect y="0.00" width="24" height="8.00" fill="#ae1c28"/><rect y="8.00" width="24" height="8.00" fill="#fff"/><rect y="16.00" width="24" height="8.00" fill="#21468b"/>',
  hu: '<rect y="0.00" width="24" height="8.00" fill="#ce2939"/><rect y="8.00" width="24" height="8.00" fill="#fff"/><rect y="16.00" width="24" height="8.00" fill="#477050"/>',
  bg: '<rect y="0.00" width="24" height="8.00" fill="#fff"/><rect y="8.00" width="24" height="8.00" fill="#00966e"/><rect y="16.00" width="24" height="8.00" fill="#d62612"/>',
  ro: '<rect x="0.00" width="8.00" height="24" fill="#002b7f"/><rect x="8.00" width="8.00" height="24" fill="#fcd116"/><rect x="16.00" width="8.00" height="24" fill="#ce1126"/>',
  cz: '<rect y="0.00" width="24" height="12.00" fill="#fff"/><rect y="12.00" width="24" height="12.00" fill="#d7141a"/><path d="M0 0L12 12L0 24z" fill="#11457e"/>',
  vn: '<rect width="24" height="24" fill="#da251d"/><polygon points="12.00,6.20 13.44,10.62 18.09,10.62 14.33,13.36 15.76,17.78 12.00,15.04 8.24,17.78 9.67,13.36 5.91,10.62 10.56,10.62" fill="#ffff00"/>',
  th: '<rect y="0.00" width="24" height="4.00" fill="#a51931"/><rect y="4.00" width="24" height="4.00" fill="#fff"/><rect y="8.00" width="24" height="8.00" fill="#2d2a4a"/><rect y="16.00" width="24" height="4.00" fill="#fff"/><rect y="20.00" width="24" height="4.00" fill="#a51931"/>',
  tr: '<rect width="24" height="24" fill="#e30a17"/><circle cx="10" cy="12" r="6" fill="#fff"/><circle cx="11.5" cy="12" r="4.8" fill="#e30a17"/><polygon points="14.30,12.00 15.89,11.48 15.89,9.81 16.87,11.16 18.46,10.65 17.48,12.00 18.46,13.35 16.87,12.84 15.89,14.19 15.89,12.52" fill="#fff"/>',
  in: '<rect y="0.00" width="24" height="8.00" fill="#ff9933"/><rect y="8.00" width="24" height="8.00" fill="#fff"/><rect y="16.00" width="24" height="8.00" fill="#138808"/><circle cx="12" cy="12" r="2.6" fill="none" stroke="#000080" stroke-width="0.7"/><circle cx="12" cy="12" r="0.6" fill="#000080"/>',
  ph: '<rect y="0.00" width="24" height="12.00" fill="#0038a8"/><rect y="12.00" width="24" height="12.00" fill="#ce1126"/><path d="M0 0L13.5 12L0 24z" fill="#fff"/><circle cx="4.6" cy="12" r="1.9" fill="#fcd116"/>',
  gr: '<rect width="24" height="24" fill="#fff"/><rect y="0.00" width="24" height="2.67" fill="#0d5eaf"/><rect y="5.33" width="24" height="2.67" fill="#0d5eaf"/><rect y="10.67" width="24" height="2.67" fill="#0d5eaf"/><rect y="16.00" width="24" height="2.67" fill="#0d5eaf"/><rect y="21.33" width="24" height="2.67" fill="#0d5eaf"/><rect width="13.33" height="13.33" fill="#0d5eaf"/><rect x="5.33" width="2.67" height="13.33" fill="#fff"/><rect y="5.33" width="13.33" height="2.67" fill="#fff"/>',
  se: '<rect width="24" height="24" fill="#006aa7"/><rect x="6" width="5" height="24" fill="#fecc02"/><rect y="9.5" width="24" height="5" fill="#fecc02"/>',
  fi: '<rect width="24" height="24" fill="#fff"/><rect x="6" width="5" height="24" fill="#002f6c"/><rect y="9.5" width="24" height="5" fill="#002f6c"/>',
  dk: '<rect width="24" height="24" fill="#c8102e"/><rect x="6" width="5" height="24" fill="#fff"/><rect y="9.5" width="24" height="5" fill="#fff"/>',
  no: '<rect width="24" height="24" fill="#ba0c2f"/><rect x="6" width="5" height="24" fill="#fff"/><rect y="9.5" width="24" height="5" fill="#fff"/><rect x="7.25" width="2.5" height="24" fill="#00205b"/><rect y="10.75" width="24" height="2.5" fill="#00205b"/>',
  il: '<rect width="24" height="24" fill="#fff"/><rect y="3" width="24" height="2.6" fill="#0038b8"/><rect y="18.4" width="24" height="2.6" fill="#0038b8"/><path d="M12 7.8L15.6 14H8.4zM12 16.2L8.4 10H15.6z" fill="none" stroke="#0038b8" stroke-width="0.9"/>',
  ir: '<rect y="0.00" width="24" height="8.00" fill="#239f40"/><rect y="8.00" width="24" height="8.00" fill="#fff"/><rect y="16.00" width="24" height="8.00" fill="#da0000"/><circle cx="12" cy="12" r="1.8" fill="#da0000"/>',
};

/** A source's language tag as the flag that stands for it: "multi" for many-language sources (shown as a globe),
 * null when no single country speaks for the language (Arabic, Traditional Chinese, a local folder). */
export type LanguageFlag = keyof typeof FLAG_ART | "multi";

const MULTI_LANGUAGE_TAGS = new Set(["all", "multi", "mul", "multiple"]);
const FLAG_BY_LANGUAGE: Record<string, string> = {
  en: "gb", ja: "jp", ko: "kr", zh: "cn", es: "es", pt: "br", fr: "fr", de: "de", it: "it", ru: "ru",
  id: "id", in: "id", vi: "vn", th: "th", tr: "tr", pl: "pl", uk: "ua", nl: "nl", hu: "hu", bg: "bg",
  ro: "ro", cs: "cz", hi: "in", fil: "ph", tl: "ph", el: "gr", sv: "se", fi: "fi", da: "dk", no: "no",
  nb: "no", nn: "no", he: "il", iw: "il", fa: "ir",
};

export function languageFlag(lang: string | null | undefined): LanguageFlag | null {
  const tag = String(lang ?? "").trim().replaceAll("_", "-").toLowerCase();
  if (!tag) return null;
  if (MULTI_LANGUAGE_TAGS.has(tag)) return "multi";
  const [base, ...subtags] = tag.split("-");
  // Traditional Chinese is read across several places; no one flag speaks for it.
  if (base === "zh" && subtags.some((subtag) => ["hant", "tw", "hk", "mo"].includes(subtag))) return null;
  // MangaDex and most sources mark Latin American Spanish "es-419" (or "es-la"), drawn with Mexico's flag.
  if (base === "es" && subtags.some((subtag) => subtag === "419" || subtag === "la")) return "mx";
  const region = subtags.find((subtag) => subtag.length === 2 && Object.hasOwn(FLAG_ART, subtag));
  if (region) return region;
  const country = FLAG_BY_LANGUAGE[base];
  return country && Object.hasOwn(FLAG_ART, country) ? country : null;
}

/** Starts a standalone label with a capital: Intl gives "português (Brasil)" in Portuguese. */
export function capitalizeLabel(label: string, locale: string): string {
  if (!label) return label;
  try {
    return label.charAt(0).toLocaleUpperCase(locale || "en") + label.slice(1);
  } catch {
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
}

/** The language's name in the app locale ("Japanese", "Japonês"); "mul" reads "Multiple languages". */
export function languageFlagName(lang: string | null | undefined, locale: string): string {
  const tag = String(lang ?? "").trim().replaceAll("_", "-");
  const code = MULTI_LANGUAGE_TAGS.has(tag.toLowerCase()) ? "mul" : tag;
  try {
    return capitalizeLabel(displayNames(locale || "en", "language").of(code) ?? tag, locale);
  } catch {
    return tag;
  }
}
