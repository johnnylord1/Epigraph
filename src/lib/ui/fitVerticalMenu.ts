/** Attach to a menu positioned absolutely inside its trigger wrapper. */
export function fitVerticalMenu(menu: HTMLElement) {
  const anchor = menu.parentElement!;
  const gap = 8;
  const titleBar = parseFloat(getComputedStyle(menu).getPropertyValue("--ep-tb-h")) || 44;
  function place() {
    const rect = anchor.getBoundingClientRect();
    const above = rect.top - titleBar - gap * 2;
    const below = window.innerHeight - rect.bottom - gap * 2;
    const flip = menu.scrollHeight > below && above > below;
    const space = Math.max(0, flip ? above : below);
    menu.style.top = flip ? "auto" : "";
    menu.style.bottom = flip ? `calc(100% + ${gap}px)` : "";
    menu.style.maxHeight = `${space}px`;
    menu.style.overflowY = menu.scrollHeight > space ? "auto" : "";
  }
  place();
  window.addEventListener("resize", place);
  function onScroll(event: Event) {
    if (event.target instanceof Element && event.target.contains(anchor)) place();
  }
  window.addEventListener("scroll", onScroll, true);
  return () => {
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", onScroll, true);
  };
}
