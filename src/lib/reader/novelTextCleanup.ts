/** Optional text cleanup applied to a sanitized novel chapter before customization and translation. */
export type NovelTextCleanup = {
  /** Split text-only paragraphs longer than this many words at sentence ends; 0 leaves them. */
  splitWords: number;
  /** Turn stylized letters (math alphabets, fullwidth, circled) back into plain ones. */
  plainLetters: boolean;
  /** Drop images and media from the chapter. */
  blockImages: boolean;
};

export const NOVEL_SPLIT_WORDS = [100, 200, 300, 500] as const;

export const NO_NOVEL_TEXT_CLEANUP: NovelTextCleanup = { splitWords: 0, plainLetters: false, blockImages: false };

// Only letters whose compatibility form is a plain letter or digit: other scripts keep their own forms
// (fullwidth punctuation in Japanese, joiners in Persian and Indic text, flags among the enclosed letters).
const STYLIZED = /[\u{1D400}-\u{1D7FF}\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\u2460-\u24FF\u2100-\u214F\u{1F100}-\u{1F1E5}]/u;
const STYLIZED_RUN = /[\u{1D400}-\u{1D7FF}\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\u2460-\u24FF\u2100-\u214F\u{1F100}-\u{1F1E5}]+/gu;
const INVISIBLE = /[\u200B\u2060\uFEFF]/g;
const SENTENCE_END = /(?<=[.!?…。！？]["'”’»)\]]?)\s+/u;
const WORDS = /\s+/;

export function plainLetters(text: string): string {
  const visible = text.replace(INVISIBLE, "");
  if (!STYLIZED.test(visible)) return visible;
  return visible.replace(STYLIZED_RUN, (run) => run.normalize("NFKC"));
}

function wordCount(text: string): number {
  return text.split(WORDS).filter(Boolean).length;
}

/** The paragraph's sentences gathered into pieces of at least `maxWords` words; the last may be shorter. */
export function splitParagraphText(text: string, maxWords: number): string[] {
  if (maxWords <= 0 || wordCount(text) <= maxWords) return [text];
  const sentences = text.split(SENTENCE_END).filter((sentence) => sentence.trim());
  if (sentences.length < 2) return [text];
  const chunks: string[] = [];
  let current: string[] = [];
  let words = 0;
  for (const sentence of sentences) {
    current.push(sentence.trim());
    words += wordCount(sentence);
    if (words >= maxWords) {
      chunks.push(current.join(" "));
      current = [];
      words = 0;
    }
  }
  if (current.length) chunks.push(current.join(" "));
  return chunks.length < 2 ? [text] : chunks;
}

export function cleanNovelHtml(html: string, cleanup: NovelTextCleanup): string {
  if (!html || (!cleanup.splitWords && !cleanup.plainLetters && !cleanup.blockImages)) return html;
  if (typeof DOMParser === "undefined") return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (cleanup.blockImages) {
    doc.body.querySelectorAll("img, picture, video, audio, source, track, svg, canvas").forEach((node) => node.remove());
    doc.body.querySelectorAll<HTMLElement>("[style*='url(']").forEach((node) => node.style.removeProperty("background-image"));
  }
  if (cleanup.plainLetters) {
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? "";
      const plain = plainLetters(text);
      if (plain !== text) node.nodeValue = plain;
    }
  }
  if (cleanup.splitWords > 0) {
    for (const paragraph of [...doc.body.querySelectorAll("p")]) {
      // Paragraphs with inline markup stay whole so links and emphasis survive, as on the phone.
      if (paragraph.childElementCount > 0) continue;
      const chunks = splitParagraphText(paragraph.textContent ?? "", cleanup.splitWords);
      if (chunks.length < 2) continue;
      paragraph.textContent = chunks[0];
      let anchor: Element = paragraph;
      for (const chunk of chunks.slice(1)) {
        const next = paragraph.cloneNode(false) as HTMLElement;
        next.textContent = chunk;
        anchor.after(next);
        anchor = next;
      }
    }
  }
  return doc.body.innerHTML;
}
