import { resolveServiceIconUrl } from "../assets/serviceIconResolver";
import anilistLogo from "../../assets/service-icons/anilist.png";
import hardcoverLogo from "../../assets/service-icons/hardcover.png";
import kitsuLogo from "../../assets/service-icons/kitsu.png";
import mangaupdatesLogo from "../../assets/service-icons/mangaupdates.png";
import myanimelistLogo from "../../assets/service-icons/myanimelist.png";

const BUNDLED_LOGOS: Record<string, string> = {
  anilist: anilistLogo,
  myanimelist: myanimelistLogo,
  kitsu: kitsuLogo,
  mangaupdates: mangaupdatesLogo,
  hardcover: hardcoverLogo,
};

/** The service's logo: the one the app ships when it has it, else the server's own, else none. */
export function trackerLogoUrl(name: string, serverIconUrl?: string | null): string | null {
  const plain = name.toLowerCase().replace(/[^a-z]/g, "");
  const bundled = Object.keys(BUNDLED_LOGOS).find((key) => plain.includes(key));
  if (bundled) return BUNDLED_LOGOS[bundled];
  if (!serverIconUrl) return null;
  const resolved = resolveServiceIconUrl(serverIconUrl, { kind: "tracker" });
  return resolved && !resolved.startsWith("data:image/svg+xml") ? resolved : null;
}
