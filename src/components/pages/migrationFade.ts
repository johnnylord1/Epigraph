// A dialog's list fades out at its foot only while more is below it: the attachment toggles
// .is-clipped as the list scrolls, resizes or gains rows.
export function fadeWhileClipped(node: HTMLElement) {
  const update = () => node.classList.toggle("is-clipped", node.scrollTop + node.clientHeight < node.scrollHeight - 2);
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
  resize?.observe(node);
  const mutations = new MutationObserver(update);
  mutations.observe(node, { childList: true, subtree: true });
  node.addEventListener("scroll", update, { passive: true });
  update();
  return () => {
    resize?.disconnect();
    mutations.disconnect();
    node.removeEventListener("scroll", update);
  };
}
