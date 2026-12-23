package epigraph.reader.comments

import kotlinx.serialization.json.JsonPrimitive

/** Keeps the source's discussion and actions in a layout sized for the reader sheet. */
internal object CommentsPagePresentation {
    fun script(composerLabel: String): String = """
        {
          const style = document.createElement('style');
          style.textContent = [
            '[data-epigraph-comments]:not(iframe) { box-sizing: border-box; inline-size: 100%; ' +
              'max-inline-size: 48rem; margin-inline: auto; padding: 12px 16px 24px; overflow-wrap: anywhere; }',
            '[data-epigraph-comments] :is([data-epigraph-duplicate-title], [data-epigraph-compose-hidden]) ' +
              '{ display: none !important; }',
            '[data-epigraph-comments] :is([id^="comment-list-"], .comment-list, .commentlist) ' +
              '{ gap: 0; margin-block-start: 4px; }',
            '[data-epigraph-comments] :is([id^="comment-list-"], .comment-list, .commentlist) > :is(article, li) ' +
              '{ padding-block: 12px; border-block-end: 1px solid color-mix(in srgb, currentColor 14%, transparent); }',
            '[data-epigraph-comments] article[id^="comment-"] .flex-1 { min-inline-size: 0; }',
            '[data-epigraph-comments] article[id^="comment-"] .avatar > div ' +
              '{ box-shadow: none; outline: 1px solid color-mix(in srgb, currentColor 18%, transparent); }',
            '[data-epigraph-comments] img { max-inline-size: 100%; }',
            '[data-epigraph-comments] :is(p img, .comment-content img, img[data-epigraph-comment-media]) ' +
              '{ height: auto; max-block-size: min(20rem, 52dvh); object-fit: contain; border-radius: 8px; }',
            'img[data-epigraph-comment-media] { display: block; margin-block: 6px; }',
            '[data-epigraph-comments] a:has(+ img[data-epigraph-comment-media]) ' +
              '{ display: inline-block; max-inline-size: min(100%, 28ch); vertical-align: bottom; ' +
              'overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
            'button[data-epigraph-compose-toggle] { appearance: none; display: flex; align-items: center; ' +
              'justify-content: space-between; gap: .75em; text-align: start; font: inherit; font-weight: 600; ' +
              'color: inherit; padding: 10px 14px; min-block-size: 44px; cursor: pointer; border-radius: 10px; ' +
              'border: 1px solid color-mix(in srgb, currentColor 16%, transparent); ' +
              'background: color-mix(in srgb, currentColor 5%, transparent); }',
            'button[data-epigraph-compose-toggle]::after { content: ""; inline-size: 7px; block-size: 7px; ' +
              'border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }',
            'button[data-epigraph-compose-toggle][aria-expanded="true"]::after { transform: rotate(225deg); }',
          ].join('\n');
          (document.head || document.documentElement).appendChild(style);

          const nestedComment = 'article, li, .comment-body, [id^="reply-"], [id^="new-reply-"]';
          const fields = 'textarea, [contenteditable="true"]';
          let composer;
          let composeButton;
          const enhance = () => {
            const heading = Array.from(keep.querySelectorAll('h1, h2, h3, [role="heading"]')).find(node =>
              /^(?:comments?|comentários|comentarios|commentaires|discussion|discussão)$/iu.test(node.textContent.trim()) &&
              !node.closest(nestedComment) && !node.querySelector('a, button, [role="button"], input'));
            if (heading) heading.setAttribute('data-epigraph-duplicate-title', '');

            const form = Array.from(keep.querySelectorAll('form')).find(node =>
              !node.closest(nestedComment) && node.querySelector(fields));
            if (form === composer) return;
            composeButton?.remove();
            composer = undefined;
            composeButton = undefined;
            const field = form?.querySelector(fields);
            if (!field?.getClientRects().length) return;

            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.textContent = ${JsonPrimitive(composerLabel)};
            toggle.setAttribute('data-epigraph-compose-toggle', '');
            if (!form.id) form.id = 'epigraph-comment-composer';
            toggle.setAttribute('aria-controls', form.id);
            const setExpanded = expanded => {
              toggle.setAttribute('aria-expanded', String(expanded));
              form.toggleAttribute('data-epigraph-compose-hidden', !expanded);
            };
            setExpanded(Boolean((field.value ?? field.textContent).trim()));
            toggle.addEventListener('click', () => {
              const open = toggle.getAttribute('aria-expanded') === 'false';
              setExpanded(open);
              if (open) form.querySelector(fields)?.focus();
            });
            composer = form;
            composeButton = toggle;
            form.before(toggle);
          };
          enhance();
          new MutationObserver(enhance).observe(keep, { childList: true, subtree: true });
        }
    """.trimIndent()
}
