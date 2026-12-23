package epigraph.reader.comments

import androidx.annotation.ColorInt

/**
 * Finds a discussion on the source page without activating its controls, and narrows the page to
 * it: the chapter itself, site chrome and overlays are hidden, so the panel shows comments only.
 *
 * Each evaluation is a single attempt; the caller retries while the page is still building and
 * shows the whole page once it gives up. Pages without a recognisable discussion are left
 * untouched. When the page is shown in the reader surface's scheme (both dark or both light), the
 * page background is cleared so the discussion sits on the reader surface; otherwise the page
 * colour is reported so the panel can take it on instead of framing a differently coloured page.
 */
internal object CommentsSectionPositioner {
    /** Attempts before the whole page is shown while the source is still loading. */
    const val FALLBACK_ATTEMPTS = 60

    /** Attempts once the page has finished loading, for discussions rendered after load. */
    const val GRACE_ATTEMPTS = 8

    /** Attempts after which the search stops even if the page never finishes loading. */
    const val MAX_ATTEMPTS = 160
    const val RETRY_DELAY_MS = 250L

    private const val READY = "ready"
    private val PAGE_COLOR = Regex("#[0-9a-f]{6}")

    /** A narrowed page; [pageSurface] is set when the panel should take on the page colour. */
    data class Located(@ColorInt val pageSurface: Int?)

    /** Reads an `evaluateJavascript` result: `null` while no discussion has been found. */
    fun parse(result: String?): Located? {
        val value = result?.trim()?.removeSurrounding("\"") ?: return null
        if (!value.startsWith(READY)) return null
        val color = value.removePrefix(READY).trim()
        return Located(
            color.takeIf(PAGE_COLOR::matches)?.let { (0xFF shl 24) or it.substring(1).toInt(16) },
        )
    }

    /**
     * [darkSurface] is the reader surface's scheme; [darkening] says whether the WebView may
     * darken light-only pages, which changes how a light page is finally shown.
     */
    fun script(darkSurface: Boolean, darkening: Boolean, composerLabel: String = "Write a comment"): String = """
        (() => {
          const darkSurface = $darkSurface;
          const darkening = $darkening;
          const root = document.documentElement;
          if (!root || !document.body) return 'none';
          const settled = root.getAttribute('data-epigraph-comments-ready');
          if (settled !== null) return ('$READY ' + settled).trim();
          const sections = [
            '#comments', '#disqus_thread', '#wpdcom', '#commentArea', '#comment-section',
            '#commentSection', '.comment-list', '.comments-section', '[data-comments]',
            '#viewerBestComment', '.comment_area',
            'main:has([class*="Comments-module_commentListContainer_"])',
            'iframe[src*="disqus.com"]',
          ].join(',');
          const reveal = /^(?:click to reveal comments|show comments|view comments|mostrar coment[aá]rios|ver coment[aá]rios)$/i;
          const visible = node => node.getClientRects().length > 0;

          const section = Array.from(document.querySelectorAll(sections)).find(visible);
          const control = section ? null : Array.from(
            document.querySelectorAll('button, summary, [role="button"], label'),
          ).find(node => visible(node) &&
            reveal.test((node.getAttribute('aria-label') || node.textContent).trim()));
          // A reveal control is usually swapped for the discussion, so its container is kept.
          const keep = section || (control && control.parentElement);
          if (!keep || keep === document.body || keep === root) return 'none';

          keep.setAttribute('data-epigraph-comments', '');
          for (let node = keep.parentElement; node && node !== root; node = node.parentElement) {
            node.setAttribute('data-epigraph-path', '');
          }
          const rules = [
            'body *:not([data-epigraph-path]):not([data-epigraph-comments]):not([data-epigraph-comments] *)' +
              ' { display: none !important; }',
            'html > :not(head):not(body) { display: none !important; }',
          ];
          // The canvas resolves any CSS colour syntax (rgb, oklch, color-mix...) to sRGB.
          const canvas = document.createElement('canvas').getContext('2d');
          const pageRgb = () => {
            for (let node = keep.parentElement; node; node = node.parentElement) {
              canvas.clearRect(0, 0, 1, 1);
              canvas.fillStyle = getComputedStyle(node).backgroundColor;
              canvas.fillRect(0, 0, 1, 1);
              const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
              if (a > 0) return [r, g, b];
            }
            return [255, 255, 255];
          };
          const linear = v => (v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
          const rgb = canvas ? pageRgb() : [255, 255, 255];
          const pageDark = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]) < 0.2;
          // A light-only page is painted dark when the WebView darkens it.
          const shownDark = pageDark ||
            (darkening && matchMedia('(prefers-color-scheme: dark)').matches);
          let pageColor = '';
          if (!canvas || shownDark === darkSurface) {
            rules.push('html, body, [data-epigraph-path] { background: transparent !important; }');
          } else {
            pageColor = '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
          }
          const style = document.createElement('style');
          style.textContent = rules.join('\n');
          (document.head || root).appendChild(style);
          root.setAttribute('data-epigraph-comments-ready', pageColor);
          ${CommentsMediaEnhancer.script}
          ${CommentsPagePresentation.script(composerLabel)}
          keep.scrollIntoView({ block: 'start' });
          return ('$READY ' + pageColor).trim();
        })();
    """.trimIndent()
}
