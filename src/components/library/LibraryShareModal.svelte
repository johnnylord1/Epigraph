<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import { invoke } from "../../lib/bridge";
  import { onMount } from "svelte";
  import { loadShareCovers, renderShareImage, shareCardGeometry } from "../../lib/library/shareImage";
  import { fetchDesktopShareManifest } from "../../lib/library/shareImport";
  import {
    buildShareManifest,
    buildShareWebUrl,
    chooseShareLinkToken,
    embedShareTokenInPng,
    encodeShareManifest,
    type ShareManifest,
  } from "../../lib/library/shareLink";
  import { buildShareText } from "../../lib/library/sharePayload";
  import type { Manga } from "../../lib/types";
  import Dialog from "../ui/Dialog.svelte";

  type CoverScope = Parameters<typeof loadShareCovers>[1];

  interface Props {
    /** The selected works, in library order. */
    mangas: readonly Manga[];
    coverScope: CoverScope;
    onClose: () => void;
  }

  let { mangas, coverScope, onClose }: Props = $props();

  /** Discord's limit for one message; a longer paste becomes a file. */
  const DISCORD_MESSAGE_LIMIT = 2000;

  let imageBlob = $state<Blob | null>(null);
  let imageUrl = $state<string | null>(null);
  let imageFailed = $state(false);
  let copied = $state<"list" | "image" | "all" | null>(null);
  let copyFailed = $state(false);
  let uploading = $state(false);
  let uploadFailed = $state(false);
  let hostedImageUrl = $state<string | null>(null);
  let resolvedShareManifest = $state<ShareManifest | null>(null);
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  const controller = new AbortController();
  let manifestReady: Promise<void> | null = null;

  const shareManifest = $derived(
    resolvedShareManifest ?? buildShareManifest(
      mangas.map((manga) => ({
        title: manga.title,
        sourceId: manga.sourceId ?? manga.source?.id ?? null,
        url: manga.url ?? null,
        webUrl: manga.realUrl ?? null,
        coverUrl: manga.thumbnailUrl ?? null,
        sourceName: manga.source?.displayName ?? manga.source?.name ?? null,
        sourceLang: manga.source?.lang ?? null,
        kind: manga.id < 0 ? "book" : "comic",
      })),
    ),
  );
  const inlineShareToken = $derived(shareManifest.works.length ? encodeShareManifest(shareManifest) : null);
  const hasImportableWorks = $derived(shareManifest.works.some((work) => work.sourceId && work.url));

  const shareListText = $derived(buildShareText(shareManifest.works.map((work) => ({ title: work.title, url: work.webUrl }))));
  const importLinkToken = $derived(chooseShareLinkToken(inlineShareToken, hostedImageUrl));
  const importLinkLine = $derived(
    importLinkToken && hasImportableWorks
      ? `[${$_("library.share.openInEpigraph")}](<${buildShareWebUrl(importLinkToken, hostedImageUrl)}>)`
      : "",
  );
  const viewListLine = $derived(
    importLinkToken
      ? `[${$_("library.share.viewList")}](<${buildShareWebUrl(importLinkToken, hostedImageUrl, { viewOnly: true })}>)`
      : "",
  );
  const shareButtonsLine = $derived([importLinkLine, viewListLine].filter(Boolean).join(" · "));
  const combinedText = $derived(
    [shareButtonsLine, hostedImageUrl ? `[Previews](${hostedImageUrl})` : ""]
      .filter(Boolean)
      .join("\n\n"),
  );
  const card = $derived(shareCardGeometry(mangas.length));
  const heading = $derived(mangas.length === 1 ? $_("library.share.titleOne") : $_("library.share.title", { count: mangas.length }));

  onMount(() => {
    let objectUrl: string | null = null;
    // Only the works the image shows need a cover; the last cell counts the rest.
    const drawn = mangas.slice(0, card.layout.covers);
    manifestReady = (async () => {
      try {
        const manifest = await fetchDesktopShareManifest(mangas, { profileId: coverScope.profileId, serverUrl: coverScope.serverUrl });
        if (controller.signal.aborted) return;
        if (manifest.works.length > 0) {
          resolvedShareManifest = manifest;
        }
      } catch {
        // Sharing the list and image still works without the import link.
      }
    })();
    void (async () => {
      let covers: (ImageBitmap | null)[] = [];
      try {
        covers = await loadShareCovers(drawn, coverScope, controller.signal);
        if (controller.signal.aborted) return;
        const blob = await renderShareImage(
          mangas.map((manga, index) => ({ title: manga.title, cover: covers[index] ?? null })),
          {
            countLabel: (count) => (count === 1 ? $_("library.share.cardCountOne") : $_("library.share.cardCount", { count })),
            moreLabel: (count) => $_("library.share.more", { count }),
          },
        );
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        imageBlob = blob;
        imageUrl = objectUrl;
      } catch {
        if (!controller.signal.aborted) imageFailed = true;
      } finally {
        covers.forEach((cover) => cover?.close());
      }
    })();

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (copiedTimer) clearTimeout(copiedTimer);
    };
  });

  function markCopied(kind: "list" | "image" | "all") {
    copyFailed = false;
    copied = kind;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copied = null;
    }, 1800);
  }

  async function copyList() {
    try {
      await navigator.clipboard.writeText(shareListText);
      markCopied("list");
    } catch {
      copyFailed = true;
    }
  }

  async function copyImage() {
    if (!imageBlob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": imageBlob })]);
      markCopied("image");
    } catch {
      copyFailed = true;
    }
  }

  async function copyAll() {
    if (!imageBlob || uploading) return;
    copyFailed = false;
    uploadFailed = false;
    if (!hostedImageUrl) {
      uploading = true;
      try {
        await manifestReady;
        if (controller.signal.aborted) return;
        const rawBuffer = await imageBlob.arrayBuffer();
        if (controller.signal.aborted) return;
        const uploadBody = inlineShareToken
          ? embedShareTokenInPng(new Uint8Array(rawBuffer), inlineShareToken)
          : rawBuffer;
        const url = await invoke<string>("plugin:library-share|upload_card", uploadBody);
        if (controller.signal.aborted) return;
        hostedImageUrl = url;
      } catch {
        if (!controller.signal.aborted) uploadFailed = true;
        return;
      } finally {
        uploading = false;
      }
    }
    try {
      await navigator.clipboard.writeText(combinedText);
      if (!controller.signal.aborted) markCopied("all");
    } catch {
      if (!controller.signal.aborted) copyFailed = true;
    }
  }
</script>

<Dialog title={heading} size="m" onconfirm={copyAll} onclose={onClose} data-library-share>
  <div
    class="preview"
    style:--share-ratio={card.width / card.height}
    aria-busy={!imageUrl && !imageFailed}
  >
    {#if imageUrl}
      <img src={imageUrl} alt={$_("library.share.imageAlt")} />
    {:else if imageFailed}
      <p class="note is-warn">{$_("library.share.imageFailed")}</p>
    {:else}
      <p class="note">{$_("library.share.preparing")}</p>
    {/if}
  </div>
  <pre class="list">{shareListText}</pre>
  <p id="library-share-upload-note" class="note">{$_("library.share.uploadNote")}</p>
  {#if combinedText.length > DISCORD_MESSAGE_LIMIT}
    <p class="note">{$_("library.share.longList")}</p>
  {/if}
  {#if uploadFailed}
    <p class="note is-warn" role="alert">{$_("library.share.uploadFailed")}</p>
  {/if}
  {#if copyFailed}
    <p class="note is-warn" role="alert">{$_("library.share.copyFailed")}</p>
  {/if}

  {#snippet footer()}
    <button type="button" class="ep-btn ep-btn--ghost" onclick={copyList} disabled={!shareListText || uploading}>
      {copied === "list" ? $_("library.share.copied") : $_("library.share.copyList")}
    </button>
    <button type="button" class="ep-btn ep-btn--ghost" onclick={copyImage} disabled={!imageBlob || uploading}>
      {copied === "image" ? $_("library.share.copied") : $_("library.share.copyImage")}
    </button>
    <button
      type="button"
      class="ep-btn ep-btn--primary"
      onclick={copyAll}
      disabled={!imageBlob || !shareListText || uploading}
      aria-describedby="library-share-upload-note"
      aria-live="polite"
    >
      {uploading ? $_("library.share.uploading") : copied === "all" ? $_("library.share.copied") : $_("library.share.copyAll")}<kbd aria-hidden="true">Enter</kbd>
    </button>
  {/snippet}
</Dialog>

<style>
  /* The card's own proportions hold its place while it is drawn. */
  .preview {
    display: grid;
    place-items: center;
    width: min(100%, calc(38vh * var(--share-ratio)));
    aspect-ratio: var(--share-ratio);
    margin: 18px auto 0;
  }

  .preview img {
    display: block;
    width: 100%;
    border-radius: 10px;
  }

  .list {
    max-height: 100px;
    margin: 18px 0 0;
    overflow: auto;
    color: var(--ep-ink-2);
    font-family: inherit;
    font-size: 13px;
    line-height: 20px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    scrollbar-width: thin;
    user-select: text;
  }

  .note {
    margin: 14px 0 0;
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 19px;
    text-wrap: pretty;
  }

  .note + .note { margin-top: 6px; }
  .preview .note { margin: 0; }
  .note.is-warn { color: var(--ep-warn); }
</style>
