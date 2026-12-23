(() => {
  if (location.protocol !== "https:" || window.top !== window) return;

  // Each source's own comments container first, then the comment systems many sites share, then the generic ones.
  const sections = [
    "#comments-section", ".comment_area", "#chapter-comment-box", ".rnf-comments", "#readerPageComments",
    "#chapter-comments", ".comments_ajax_box", ".series-comment-contents", "#mc-comments-wrapper", ".mcs-comments",
    "#aqua-comments-section", ".nova-reader-comment-section", "#dlc-comments-wrapper", "#novel-comments",
    ".asura-chapter-comments-section", "section.comment-theme", ".comment-tab", "#comment-wrapper", "#comment-root",
    '[x-data^="deferredComments"]', ".fictioneer-comments", "#wpdcom", "#wpd-threads",
    "#disqus_thread", "#graphcomment", "#remark42", ".fb-comments", "#comments", "#commentArea", "#comment-section",
    "#commentSection", ".comments-area", ".comments-container", ".comment-list", ".comments-section", "[data-comments]",
    'iframe[src*="disqus.com"]', 'iframe[src*="zmio.org"]', "div#comment",
  ];
  const heading = /^(?:chapter\s+)?(?:comments?|coment[aá]rios?|discussion)\s*\(?[\d.,]*\)?$/i;
  // Controls that only unfold the comments in place; the page's links are never followed. Sites whose button says
  // nothing a pattern can read are known by the button itself (Iken's floating button only mounts its comments
  // once they are near).
  const triggers = [
    ".chapter-comments-reveal", ".reader-page-comments-trigger", "#comment-trigger", "#aqua-comments-btn", "#chr-comment",
    'button[title="Comments"][aria-label^="Comments"]',
  ];
  const reveal = /^(?:(?:click to )?(?:reveal|show|view|load) (?:all )?comments|(?:mostrar|ver|carregar) coment[aá]rios|\d[\d.,]*\s+comments?)$/i;
  const visible = element => !element.closest('[aria-hidden="true"]') && (element.checkVisibility
    ? element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    : element.getClientRects().length > 0);
  const words = element => element.textContent.replace(/\s+/g, " ").trim();
  let tries = 0;
  let settled = -1;
  let unfolded = false;
  let stopped = false;

  function section() {
    for (const selector of sections) {
      const match = Array.from(document.querySelectorAll(selector)).find(visible);
      if (match) return match;
    }
    return Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6"))
      .find(element => visible(element) && heading.test(words(element)));
  }

  function control() {
    const known = Array.from(document.querySelectorAll(triggers.join(", ")))
      .find(element => visible(element) && !(element instanceof HTMLAnchorElement && /^https?:/i.test(element.getAttribute("href") ?? "")));
    return known ?? Array.from(document.querySelectorAll('button, summary, [role="button"], a[href^="javascript:"], a[href="#"]'))
      .find(element => visible(element) && reveal.test(words(element)));
  }

  function locate() {
    if (stopped) return;
    const target = section();
    if (target) {
      // Images above it keep loading and push it down, so stay with it until the page settles.
      if (Math.abs(target.getBoundingClientRect().top) > 48) target.scrollIntoView({ block: "start" });
    } else if (!unfolded && document.readyState === "complete") {
      if (settled < 0) settled = tries;
      // Only once the page's scripts have wired their controls up: a framework may still be hydrating a moment
      // after the page has loaded, and an earlier click does nothing.
      const button = tries - settled >= 6 ? control() : null;
      if (button) {
        unfolded = true;
        button.scrollIntoView({ block: "start" });
        button.click();
      }
    }
    if (++tries < 40) setTimeout(locate, 250);
  }

  // The moment the person scrolls, types or clicks, the page is theirs.
  for (const type of ["wheel", "keydown", "pointerdown", "touchstart"]) {
    addEventListener(type, event => { if (event.isTrusted) stopped = true; }, { capture: true, passive: true });
  }
  document.addEventListener("click", event => {
    const anchor = event.target instanceof Element && event.target.closest('a[target="_blank"]');
    if (anchor && event.isTrusted && anchor.protocol === "https:") anchor.target = "_self";
  }, true);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", locate, { once: true });
  else locate();
})();
