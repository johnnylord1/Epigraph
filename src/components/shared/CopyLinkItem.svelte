<script lang="ts">
  import Check from "phosphor-svelte/lib/Check";
  import ShareNetwork from "phosphor-svelte/lib/ShareNetwork";
  import { _, translate } from "../../lib/i18n/runtime";
  import { addToast } from "../../store/state.svelte";

  /** Long enough to read "Copied" before the menu goes. */
  const CONFIRM_MS = 900;

  interface Props {
    url: string;
    /** Closes the menu this item sits in. */
    onclose?: () => void;
  }

  let { url, onclose }: Props = $props();

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => () => clearTimeout(timer));

  async function copy() {
    if (copied) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch (error) {
      addToast({ kind: "error", title: translate("library_share_copyFailed"), body: error instanceof Error ? error.message : String(error) });
      return;
    }
    copied = true;
    timer = setTimeout(() => onclose?.(), CONFIRM_MS);
  }
</script>

<button class={["series-utility", "copy-link", copied && "is-copied"]} type="button" onclick={() => void copy()}>
  {#if copied}<Check size={15} weight="bold" />{:else}<ShareNetwork size={14} weight="light" />{/if}
  <span aria-live="polite">{copied ? $_("library_share_copied") : $_("library_share_action")}</span>
</button>

<style>
  .copy-link.is-copied { background: var(--ep-hover) !important; }
  .copy-link.is-copied :global(svg) { color: var(--ep-ok) !important; }
</style>
