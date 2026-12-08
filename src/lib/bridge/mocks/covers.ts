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

function wrapTitle(title: string, maxChars = 14, maxLines = 3): string[] {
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

interface CoverPalette {
  top: string;
  mid: string;
  deep: string;
  accent: string;
  accent2: string;
  ink: string;
}

// High-contrast editorial print palettes across the full hue wheel so dev previews
// embody "Covers are the color" and give CoverLight distinct dominant hues.
const PALETTES: readonly CoverPalette[] = [
  { top: "#e85d3f", mid: "#8f2b2a", deep: "#1c0e14", accent: "#ffd07b", accent2: "#f59d6e", ink: "#fff6ec" }, // vermilion lantern
  { top: "#2c7da0", mid: "#134663", deep: "#091824", accent: "#a8e6cf", accent2: "#66c2d6", ink: "#eef9fc" }, // harbor cyan
  { top: "#c79a4b", mid: "#6f491f", deep: "#1c130b", accent: "#fff0b8", accent2: "#e8be74", ink: "#fdf7eb" }, // sunlit ochre
  { top: "#5b8e55", mid: "#284d2e", deep: "#0c1911", accent: "#d9ef9f", accent2: "#8cc983", ink: "#f2faee" }, // botanical jade
  { top: "#b5496d", mid: "#5c1f3a", deep: "#1a0b15", accent: "#ffc2d1", accent2: "#e884a4", ink: "#fdf1f5" }, // rosewood dusk
  { top: "#5c6bc0", mid: "#29346e", deep: "#0d1129", accent: "#c5d1ff", accent2: "#8fa4f2", ink: "#f0f3ff" }, // indigo observatory
  { top: "#d97736", mid: "#7c3718", deep: "#1e100a", accent: "#ffe0a3", accent2: "#f2a666", ink: "#fff7ed" }, // autumn persimmon
  { top: "#2a9d8f", mid: "#155754", deep: "#091c1e", accent: "#b8f2e6", accent2: "#63ccc0", ink: "#edfaf8" }, // seafoam porcelain
  { top: "#8a5cf6", mid: "#42277d", deep: "#120c24", accent: "#e2d4ff", accent2: "#b695ff", ink: "#f7f3ff" }, // twilight amethyst
  { top: "#c94c4c", mid: "#661e24", deep: "#1a090d", accent: "#ffd6c4", accent2: "#eb8882", ink: "#fff2f0" }, // crimson woodblock
  { top: "#48829e", mid: "#214359", deep: "#0b1721", accent: "#f2d398", accent2: "#89bdd6", ink: "#f2f8fc" }, // alpine slate + gold
  { top: "#9c823c", mid: "#4d421e", deep: "#16140b", accent: "#efe3a8", accent2: "#c7b169", ink: "#faf8ed" }, // antique olive brass
];

function buildArtwork(variant: number, w: number, h: number, p: CoverPalette, hash: number): string {
  const cx = Math.round(w * (0.34 + ((hash % 32) / 100)));
  const cy = Math.round(h * (0.28 + (((hash >>> 6) % 18) / 100)));

  switch (variant % 6) {
    case 0: // Architectural arch + rising sun disc
      return `
        <circle cx="${w * 0.5}" cy="${h * 0.34}" r="54" fill="${p.accent}" opacity="0.92"/>
        <circle cx="${w * 0.5}" cy="${h * 0.34}" r="88" fill="url(#glow)" opacity="0.55"/>
        <path d="M 38 ${h} L 38 ${h * 0.36} A 82 82 0 0 1 202 ${h * 0.36} L 202 ${h} Z" fill="none" stroke="${p.ink}" stroke-width="1.5" opacity="0.28"/>
        <path d="M 0 ${h * 0.58} Q ${w * 0.28} ${h * 0.44}, ${w * 0.54} ${h * 0.56} T ${w} ${h * 0.5} L ${w} ${h} L 0 ${h} Z" fill="${p.deep}" opacity="0.78"/>
        <path d="M 0 ${h * 0.67} Q ${w * 0.42} ${h * 0.56}, ${w * 0.78} ${h * 0.68} L ${w} ${h * 0.63} L ${w} ${h} L 0 ${h} Z" fill="${p.deep}" opacity="0.95"/>
        <rect x="20" y="20" width="${w - 40}" height="${h - 40}" rx="3" fill="none" stroke="${p.ink}" stroke-width="1" opacity="0.18"/>
      `;
    case 1: // Celestial astrolabe & crescent
      return `
        <circle cx="${cx}" cy="${cy}" r="94" fill="url(#glow)"/>
        <circle cx="${cx}" cy="${cy}" r="64" fill="none" stroke="${p.accent}" stroke-width="1.2" opacity="0.45"/>
        <circle cx="${cx}" cy="${cy}" r="42" fill="none" stroke="${p.ink}" stroke-width="1" stroke-dasharray="3 5" opacity="0.45"/>
        <circle cx="${cx}" cy="${cy}" r="24" fill="${p.accent}" opacity="0.92"/>
        <circle cx="${cx + 9}" cy="${cy - 5}" r="21" fill="${p.mid}"/>
        <line x1="0" y1="${cy + 78}" x2="${w}" y2="${cy - 44}" stroke="${p.accent2}" stroke-width="1" opacity="0.32"/>
        <circle cx="${w - 48}" cy="${cy - 26}" r="4" fill="${p.accent}"/>
        <circle cx="46" cy="${cy + 56}" r="2.5" fill="${p.ink}" opacity="0.75"/>
        <path d="M 0 ${h * 0.68} L ${w * 0.34} ${h * 0.54} L ${w * 0.68} ${h * 0.64} L ${w} ${h * 0.52} L ${w} ${h} L 0 ${h} Z" fill="${p.deep}" opacity="0.88"/>
      `;
    case 2: // Botanical silhouettes over warm horizon
      return `
        <rect x="0" y="${h * 0.44}" width="${w}" height="${h * 0.24}" fill="${p.accent2}" opacity="0.22"/>
        <circle cx="${w * 0.72}" cy="${h * 0.27}" r="42" fill="${p.accent}" opacity="0.9"/>
        <path d="M ${w * 0.14} ${h * 0.8} C ${w * 0.18} ${h * 0.45}, ${w * 0.38} ${h * 0.32}, ${w * 0.52} ${h * 0.18}" fill="none" stroke="${p.deep}" stroke-width="4" opacity="0.85"/>
        <ellipse cx="${w * 0.28}" cy="${h * 0.46}" rx="28" ry="11" transform="rotate(-34 ${w * 0.28} ${h * 0.46})" fill="${p.deep}" opacity="0.78"/>
        <ellipse cx="${w * 0.43}" cy="${h * 0.34}" rx="24" ry="10" transform="rotate(24 ${w * 0.43} ${h * 0.34})" fill="${p.deep}" opacity="0.72"/>
        <ellipse cx="${w * 0.22}" cy="${h * 0.58}" rx="34" ry="13" transform="rotate(18 ${w * 0.22} ${h * 0.58})" fill="${p.deep}" opacity="0.85"/>
        <path d="M 0 ${h * 0.64} Q ${w * 0.5} ${h * 0.58}, ${w} ${h * 0.67} L ${w} ${h} L 0 ${h} Z" fill="${p.deep}" opacity="0.9"/>
      `;
    case 3: // Geometric Swiss / lithograph print
      return `
        <polygon points="0,0 ${w},0 ${w},${h * 0.48} 0,${h * 0.32}" fill="${p.top}" opacity="0.75"/>
        <circle cx="${w * 0.36}" cy="${h * 0.38}" r="62" fill="${p.accent}" opacity="0.92"/>
        <rect x="${w * 0.46}" y="${h * 0.22}" width="${w * 0.42}" height="${h * 0.42}" rx="6" fill="${p.deep}" opacity="0.82"/>
        <circle cx="${w * 0.67}" cy="${h * 0.43}" r="22" fill="${p.accent2}" opacity="0.9"/>
        <line x1="20" y1="${h * 0.66}" x2="${w - 20}" y2="${h * 0.66}" stroke="${p.accent}" stroke-width="1.5" opacity="0.5"/>
      `;
    case 4: // Harbor waves & lantern tower
      return `
        <circle cx="${w * 0.5}" cy="${h * 0.3}" r="76" fill="url(#glow)"/>
        <circle cx="${w * 0.5}" cy="${h * 0.3}" r="28" fill="${p.accent}" opacity="0.95"/>
        <rect x="${w * 0.46}" y="${h * 0.3}" width="${w * 0.08}" height="${h * 0.34}" fill="${p.deep}" opacity="0.9"/>
        <polygon points="${w * 0.42},${h * 0.32} ${w * 0.58},${h * 0.32} ${w * 0.5},${h * 0.23}" fill="${p.deep}"/>
        <path d="M 0 ${h * 0.56} Q ${w * 0.25} ${h * 0.51}, ${w * 0.5} ${h * 0.56} T ${w} ${h * 0.56} L ${w} ${h} L 0 ${h} Z" fill="${p.mid}" opacity="0.85"/>
        <path d="M 0 ${h * 0.63} Q ${w * 0.25} ${h * 0.58}, ${w * 0.5} ${h * 0.63} T ${w} ${h * 0.63} L ${w} ${h} L 0 ${h} Z" fill="${p.deep}" opacity="0.82"/>
        <rect x="${w * 0.47}" y="${h * 0.59}" width="${w * 0.06}" height="3" rx="1.5" fill="${p.accent}" opacity="0.7"/>
        <rect x="${w * 0.43}" y="${h * 0.65}" width="${w * 0.14}" height="2.5" rx="1.2" fill="${p.accent}" opacity="0.45"/>
      `;
    default: // Diagonal prism / stained glass light
      return `
        <polygon points="${w * 0.12},0 ${w * 0.72},0 ${w * 0.42},${h * 0.74} 0,${h * 0.56}" fill="${p.accent2}" opacity="0.34"/>
        <polygon points="${w * 0.48},0 ${w},0 ${w},${h * 0.62} ${w * 0.26},${h * 0.42}" fill="${p.accent}" opacity="0.28"/>
        <circle cx="${w * 0.64}" cy="${h * 0.31}" r="46" fill="${p.accent}" opacity="0.9"/>
        <path d="M 24 ${h * 0.54} L ${w - 24} ${h * 0.22}" stroke="${p.ink}" stroke-width="1.2" opacity="0.32"/>
        <path d="M 0 ${h * 0.62} L ${w} ${h * 0.48} L ${w} ${h} L 0 ${h} Z" fill="${p.deep}" opacity="0.9"/>
      `;
  }
}

export function generateMockCoverDataUri(
  id: string | number,
  title: string,
  kind: "comic" | "novel" | "book" = "comic",
): string {
  const hash = hashId(`${id}:${title}`);
  const palette = PALETTES[hash % PALETTES.length];
  const width = 240;
  const height = kind === "book" ? 340 : 360;

  const lines = wrapTitle(title);
  const baseTextY = height - 26 - (lines.length - 1) * 24;
  const textEls = lines
    .map(
      (line, idx) =>
        `<text x="20" y="${baseTextY + idx * 24}" fill="${palette.ink}" font-family="Georgia, 'Times New Roman', serif" font-size="19" font-weight="600" letter-spacing="-0.2" opacity="0.97">${escapeXml(line)}</text>`,
    )
    .join("");

  const artwork = buildArtwork(hash >>> 4, width, height, palette, hash);
  const issueTag = kind === "book" ? "BOOK" : kind === "novel" ? "NOVEL" : `VOL. ${1 + (hash % 18)}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0.18" y2="1">
        <stop offset="0%" stop-color="${palette.top}"/>
        <stop offset="52%" stop-color="${palette.mid}"/>
        <stop offset="100%" stop-color="${palette.deep}"/>
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="${palette.accent}" stop-opacity="0.92"/>
        <stop offset="55%" stop-color="${palette.accent2}" stop-opacity="0.3"/>
        <stop offset="100%" stop-color="${palette.accent2}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${palette.deep}" stop-opacity="0"/>
        <stop offset="48%" stop-color="${palette.deep}" stop-opacity="0.65"/>
        <stop offset="100%" stop-color="${palette.deep}" stop-opacity="0.94"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#bg)"/>
    ${artwork}
    <rect y="${Math.round(height * 0.54)}" width="${width}" height="${Math.round(height * 0.46)}" fill="url(#scrim)"/>
    <text x="20" y="34" fill="${palette.ink}" font-family="system-ui, sans-serif" font-size="9.5" font-weight="700" letter-spacing="1.6" opacity="0.7">${issueTag}</text>
    ${textEls}
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
