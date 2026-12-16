// The page canvas is its own stacking context under the sidebar and title bar, so a dialog's scrim
// moves to <body> to cover the whole window. Wrap the node in an element of its own: that is what
// Svelte takes out of the page when the dialog closes.
export function portalToBody(node: HTMLElement) {
  document.body.append(node);
  return () => node.remove();
}
