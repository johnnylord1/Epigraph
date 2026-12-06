function hashId(id: string | number): number {
  const str = String(id);
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function wrapTitle(title: string, maxChars = 15, maxLines = 3): string[] {
  const words = title.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word.slice(0, maxChars);
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word.slice(0, maxChars);
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

// Curated twilight/editorial palettes for browser dev mocks so previews reflect real illustrated covers.
const PALETTES: ReadonlyArray<readonly [string, string, string, string]> = [
  ["#1b1429", "#3c234d", "#e3a776", "#f4ebf9"], // indigo twilight + warm lantern gold
  ["#10212b", "#244757", "#9ed4d9", "#edf7f9"], // deep harbor teal + mist
  ["#26141a", "#522531", "#e8a298", "#faf0ee"], // dusk crimson + coral light
  ["#13221a", "#264734", "#c5d69e", "#eff5ea"], // forest moss + pale amber
  ["#1d1826", "#372e54", "#b8a7ea", "#f3f0fc"], // midnight violet + lavender moon
  ["#241b14", "#4f3825", "#e6c387", "#faf4e8"], // burnt umber + candlelight
  ["#141d2e", "#283d61", "#9bbbe8", "#edf3fc"], // alpine navy + starlight
];

export function generateMockCoverDataUri(
  id: string | number,
  title: string,
  kind: "comic" | "novel" | "book" = "comic",
): string {
  const hash = hashId(id);
  const [deep, mid, glow, ink] = PALETTES[hash % PALETTES.length];
  const width = 240;
  const height = kind === "book" ? 340 : 360;
  const moonX = 58 + (hash % 124);
  const moonY = 76 + ((hash >>> 8) % 68);
  const moonR = 26 + ((hash >>> 12) % 24);
  const horizonY = Math.round(height * 0.62);
  const ridge1 = `M0 ${horizonY + 26} Q ${width * 0.28} ${horizonY - 24}, ${width * 0.56} ${horizonY + 8} T ${width} ${horizonY - 12} L ${width} ${height} L 0 ${height} Z`;
  const ridge2 = `M0 ${horizonY + 46} Q ${width * 0.36} ${horizonY + 8}, ${width * 0.72} ${horizonY + 34} T ${width} ${horizonY + 18} L ${width} ${height} L 0 ${height} Z`;

  const lines = wrapTitle(title);
  const baseTextY = height - 28 - (lines.length - 1) * 23;
  const textEls = lines
    .map(
      (line, idx) =>
        `<text x="20" y="${baseTextY + idx * 23}" fill="${ink}" font-family="Georgia, 'Times New Roman', serif" font-size="18" font-weight="500" opacity="0.94">${escapeXml(line)}</text>`,
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0.2" y2="1">
        <stop offset="0%" stop-color="${deep}"/>
        <stop offset="68%" stop-color="${mid}"/>
        <stop offset="100%" stop-color="${deep}"/>
      </linearGradient>
      <radialGradient id="orb" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/>
        <stop offset="55%" stop-color="${glow}" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="${glow}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${deep}" stop-opacity="0"/>
        <stop offset="100%" stop-color="${deep}" stop-opacity="0.88"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#sky)"/>
    <circle cx="${moonX}" cy="${moonY}" r="${moonR * 2.4}" fill="url(#orb)"/>
    <circle cx="${moonX}" cy="${moonY}" r="${moonR * 0.52}" fill="${glow}" opacity="0.88"/>
    <path d="${ridge1}" fill="${deep}" opacity="0.58"/>
    <path d="${ridge2}" fill="${deep}" opacity="0.82"/>
    <rect y="${Math.round(height * 0.56)}" width="${width}" height="${Math.round(height * 0.44)}" fill="url(#fade)"/>
    ${textEls}
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
