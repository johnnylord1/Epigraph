/**
 * Marks every image once it arrived or failed (`data-loaded`), so a cover still on its way can say
 * so and a failed one never shows the browser's broken-image icon. See styles/covers.css.
 */
export function installCoverLoadState(target: Document = document): () => void {
  const mark = (event: Event) => {
    if (event.target instanceof HTMLImageElement) event.target.dataset.loaded = event.type === "load" ? "yes" : "failed";
  };
  // Image events do not bubble; they are heard on the way down.
  target.addEventListener("load", mark, true);
  target.addEventListener("error", mark, true);
  return () => {
    target.removeEventListener("load", mark, true);
    target.removeEventListener("error", mark, true);
  };
}
