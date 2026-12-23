<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import Dialog from "../ui/Dialog.svelte";

  let { name, onConfirm, onClose }: { name: string; onConfirm: () => void; onClose: () => void } = $props();
</script>

<Dialog title={$_("themeEditor_deleteConfirm", { name })} lede={$_("themeEditor_deleteLede")} size="s" ask onconfirm={onConfirm} onclose={onClose} data-theme-delete>
  {#snippet footer()}
    <button type="button" class="ep-btn ep-btn--ghost" onclick={onClose}>{$_("ui_cancel")}<kbd aria-hidden="true">Esc</kbd></button>
    <button type="button" class="ep-btn ep-btn--danger" onclick={onConfirm}>{$_("common_delete")}<kbd aria-hidden="true">Enter</kbd></button>
  {/snippet}
</Dialog>
