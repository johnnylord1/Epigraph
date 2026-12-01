const MUTED_PALETTE = [
  "#2B3A4A",
  "#3B3248",
  "#2F4538",
  "#4A3531",
  "#3D402E",
  "#2D3F4E",
  "#45343E",
  "#354242",
  "#463D2F",
  "#31384C",
];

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

function wrapTitle(title: string, maxChars = 16, maxLines = 4): string[] {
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

export function generateMockCoverDataUri(
  id: string | number,
  title: string,
  kind: "comic" | "novel" | "book" = "comic",
): string {
  const hash = hashId(id);
  const bg = MUTED_PALETTE[hash % MUTED_PALETTE.length];
  const width = 240;
  const height = kind === "book" ? 340 : 360;
  const lines = wrapTitle(title);
  const startY = Math.round(height * 0.42) - ((lines.length - 1) * 14);
  const textEls = lines
    .map(
      (line, idx) =>
        `<text x="${width / 2}" y="${startY + idx * 28}" text-anchor="middle" fill="#EAECEF" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="600">${escapeXml(line)}</text>`,
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}"/><rect x="14" y="14" width="${width - 28}" height="${height - 28}" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>${textEls}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
