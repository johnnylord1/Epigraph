(() => {
  if (location.protocol !== "https:" || window.top !== window) return;

  // Each source's own comments container first, then the common comment plugins.
  const sections = [
    "#comments-section", ".comment_area", "#comments", "#disqus_thread", "#wpdcom", "#commentArea",
    "#comment-section", "#commentSection", ".comments-area", ".comments-container", ".comment-list",
    ".comments-section", "[data-comments]", 'iframe[src*="disqus.com"]',
  ];
  const heading = /^(?:chapter\s+)?(?:comments?|coment[aá]rios?|discussion)\s*\(?[\d.,]*\)?$/i;
  // Controls that only unfold the comments in place; the page's links are never followed.
  const reveal = /^(?:(?:click to )?(?:reveal|show|view|load) (?:all )?comments|(?:mostrar|ver|carregar) coment[aá]rios|\d[\d.,]*\s+comments?)$/i;
  const visible = element => !element.closest('[aria-hidden="true"]') && (element.checkVisibility
    ? element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    : element.getClientRects().length > 0);
  const words = element => element.textContent.replace(/\s+/g, " ").trim();
  let tries = 0;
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
    return Array.from(document.querySelectorAll('button, summary, [role="button"], a[href^="javascript:"], a[href="#"]'))
      .find(element => visible(element) && reveal.test(words(element)));
  }

  function locate() {
    if (stopped) return;
    const target = section();
    if (target) {
      // Images above it keep loading and push it down, so stay with it until the page settles.
      if (Math.abs(target.getBoundingClientRect().top) > 48) target.scrollIntoView({ block: "start" });
    } else if (!unfolded && document.readyState === "complete") {
      // Only once the page's scripts have wired their controls up; an earlier click does nothing.
      const button = control();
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
