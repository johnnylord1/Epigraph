package epigraph.reader.comments

/**
 * Turns direct HTTPS raster links in the isolated comments page into inline image previews.
 *
 * The snippet is evaluated after the positioning script marks the selected comments container
 * as `keep`. It changes only nodes in that container, leaves source HTML as DOM data,
 * and routes new previews through the reader's bounded public image loader.
 */
internal object CommentsMediaEnhancer {
    const val PREVIEW_PREFIX = "https://epigraph-comment-media.invalid/?url="

    /** JavaScript block to insert after `keep` receives `data-epigraph-comments`. */
    val script: String = """
        (() => {
          if (typeof keep === 'undefined' || !keep || !document.documentElement) return;

          const root = document.documentElement;
          const readyAttribute = 'data-epigraph-comments-media-ready';
          if (root.hasAttribute(readyAttribute)) return;

          const previewPrefix = '$PREVIEW_PREFIX';
          const mediaAttribute = 'data-epigraph-comment-media';
          const processedAnchors = new WeakSet();
          const processedTextNodes = new WeakSet();
          const urlPattern = /https:\/\/[^\s<>"']+/gi;
          const rasterPath = /\.(?:apng|avif|bmp|gif|jpe?g|png|webp)$/i;
          const ignoredTags = new Set([
            'a', 'code', 'noscript', 'pre', 'script', 'style', 'template', 'textarea',
          ]);

          const imageUrl = value => {
            const candidate = value.trim();
            if (
              candidate.length === 0 || candidate.length > 4096 ||
                /[\x00-\x1f\x7f]/.test(candidate) || !/^https:\/\//i.test(candidate)
            ) {
              return null;
            }
            try {
              const url = new URL(candidate);
              if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
              return rasterPath.test(url.pathname) ? url.href : null;
            } catch (_) {
              return null;
            }
          };

          const hasAdjacentPreview = anchor => {
            let sibling = anchor.nextSibling;
            while (sibling && sibling.nodeType === 3 && sibling.nodeValue.trim() === '') {
              sibling = sibling.nextSibling;
            }
            return Boolean(
              sibling && sibling.nodeType === 1 && sibling.tagName.toLowerCase() === 'img' &&
                sibling.hasAttribute(mediaAttribute),
            );
          };

          const makePreview = () => {
            const image = document.createElement('img');
            image.setAttribute(mediaAttribute, '');
            image.alt = '';
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            image.addEventListener('error', () => image.remove(), { once: true });
            return image;
          };
          const previewUrl = source => previewPrefix + encodeURIComponent(source);

          const processAnchor = anchor => {
            if (processedAnchors.has(anchor)) return;
            processedAnchors.add(anchor);
            const source = imageUrl(anchor.getAttribute('href') || '');
            if (!source || anchor.querySelector('img') || hasAdjacentPreview(anchor)) return;
            const preview = makePreview();
            const parent = anchor.parentNode;
            if (!parent) return;
            parent.insertBefore(preview, anchor.nextSibling);
            preview.setAttribute('src', previewUrl(source));
          };

          const hasIgnoredAncestor = node => {
            for (let parent = node.parentElement; parent && keep.contains(parent); parent = parent.parentElement) {
              if (ignoredTags.has(parent.tagName.toLowerCase())) return true;
            }
            return false;
          };

          const processText = node => {
            if (processedTextNodes.has(node)) return;
            processedTextNodes.add(node);
            if (!node.parentNode || hasIgnoredAncestor(node)) return;

            const text = node.nodeValue;
            const fragment = document.createDocumentFragment();
            const previews = [];
            let cursor = 0;
            let changed = false;
            let match;
            urlPattern.lastIndex = 0;
            while ((match = urlPattern.exec(text)) !== null) {
              const visibleUrl = match[0].replace(/[.,!?;:)\]}]+$/g, '');
              const source = imageUrl(visibleUrl);
              if (!source) continue;

              fragment.appendChild(document.createTextNode(text.slice(cursor, match.index)));
              const anchor = document.createElement('a');
              anchor.setAttribute('href', source);
              anchor.appendChild(document.createTextNode(visibleUrl));
              processedAnchors.add(anchor);
              fragment.appendChild(anchor);
              const preview = makePreview();
              fragment.appendChild(preview);
              previews.push({ preview, source });
              cursor = match.index + visibleUrl.length;
              changed = true;
            }

            if (!changed) return;
            fragment.appendChild(document.createTextNode(text.slice(cursor)));
            const parent = node.parentNode;
            if (!parent) return;
            parent.replaceChild(fragment, node);
            for (const entry of previews) {
              if (entry.preview.parentNode) entry.preview.setAttribute('src', previewUrl(entry.source));
            }
          };

          const scan = node => {
            if (!node) return;
            if (node.nodeType === 3) {
              processText(node);
              return;
            }
            if (node.nodeType !== 1 && node !== keep) return;
            if (node.nodeType === 1) {
              const tag = node.tagName.toLowerCase();
              if (tag === 'img') return;
              if (tag === 'a') processAnchor(node);
              if (ignoredTags.has(tag)) return;
            }
            for (const child of Array.from(node.childNodes)) scan(child);
          };

          scan(keep);
          if (typeof MutationObserver === 'function') {
            const observer = new MutationObserver(records => {
              for (const record of records) {
                for (const added of Array.from(record.addedNodes)) scan(added);
              }
            });
            observer.observe(keep, { childList: true, subtree: true });
          }
          root.setAttribute(readyAttribute, '');
        })();
    """.trimIndent()
}
