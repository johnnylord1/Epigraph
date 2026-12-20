<script lang="ts">
  import { Check } from "phosphor-svelte";
  import { formatAppList } from "../../lib/i18n/format";
  import { _ } from "../../lib/i18n/runtime";
  import { peekCoverHue, resolveCoverHue } from "../../lib/ui/coverHue";
  import Cover from "../ui/Cover.svelte";
  import Dialog from "../ui/Dialog.svelte";

  type Props = {
    works: ReadonlyArray<{ title: string; coverSrc?: string | null }>;
    /** Comics stay readable from their source; a book's file and place go with it; a novel's place goes with it. */
    kind?: "comics" | "books" | "novels";
    /** Downloaded chapters the works hold together. With none, the dialog doesn't offer to delete them. */
    downloadedChapters?: number;
    onConfirm: (options: { deleteDownloads: boolean }) => void;
    onClose: () => void;
  };

  const NAMED_WORKS = 3;

  let { works, kind = "comics", downloadedChapters = 0, onConfirm, onClose }: Props = $props();
  let deleteDownloads = $state(true);

  const one = $derived(works.length === 1);
  const title = $derived(
    one ? $_("library_removal_titleOne", { title: works[0].title }) : $_("library_removal_titleMany", { count: works.length }),
  );
  const names = $derived.by(() => {
    if (one) return "";
    const rest = works.length - NAMED_WORKS;
    const named = works.slice(0, NAMED_WORKS).map((work) => work.title);
    return formatAppList(rest > 0 ? [...named, $_("library_removal_andMore", { count: rest })] : named);
  });
  const kept = $derived(
    kind === "books"
      ? $_(one ? "library_removal_booksOne" : "library_removal_booksMany")
      : kind === "novels"
        ? $_(one ? "library_removal_novelsOne" : "library_removal_novelsMany")
        : $_(one ? "library_removal_keptOne" : "library_removal_keptMany"),
  );

  // The first work stands in front, the next two lean out behind it.
  const fan = $derived.by(() => {
    const [front, left, right] = works;
    if (!left) return [{ work: front, place: "front" }];
    return [{ work: left, place: "left" }, ...(right ? [{ work: right, place: "right" }] : []), { work: front, place: "front" }];
  });

  const frontCover = $derived(works[0]?.coverSrc ?? "");
  let hue = $derived(frontCover ? peekCoverHue(frontCover, works[0].title) : 293);

  $effect(() => {
    if (!frontCover) return;
    let cancelled = false;
    void resolveCoverHue(frontCover, works[0].title).then((resolved) => {
      if (!cancelled) hue = resolved;
    });
    return () => {
      cancelled = true;
    };
  });

  function confirm() {
    onConfirm({ deleteDownloads: deleteDownloads && downloadedChapters > 0 });
  }
</script>

<Dialog
  {title}
  size="s"
  ask
  litHue={hue}
  closeLabel={$_("library_removal_close")}
  onconfirm={confirm}
  onclose={onClose}
  data-library-confirm
>
  {#snippet header(titleId)}
    <div class="fan" class:is-pair={fan.length === 2} aria-hidden="true">
      {#each fan as entry (entry.place)}
        <span class={["fan-cover", `is-${entry.place}`]}><Cover src={entry.work.coverSrc} /></span>
      {/each}
    </div>
    <h2 id={titleId}>{title}</h2>
    <p class="ep-dlg__lede">{names ? `${names}. ${kept}` : kept}</p>
  {/snippet}

  {#if downloadedChapters > 0}
    <button type="button" class="ep-dlg-check downloads" role="checkbox" aria-checked={deleteDownloads} onclick={() => (deleteDownloads = !deleteDownloads)}>
      <span class="ep-check">{#if deleteDownloads}<Check weight="bold" aria-hidden="true" />{/if}</span>
      {downloadedChapters === 1 ? $_("library_removal_downloadsOne") : $_("library_removal_downloads", { count: downloadedChapters })}
    </button>
  {/if}

  {#snippet footer()}
    <button type="button" class="ep-btn ep-btn--ghost" onclick={onClose}>{$_("ui_cancel")}<kbd aria-hidden="true">Esc</kbd></button>
    <button type="button" class="ep-btn ep-btn--danger" onclick={confirm}>{$_("common_remove")}<kbd aria-hidden="true">Enter</kbd></button>
  {/snippet}
</Dialog>

<style>
  .fan {
    position: relative;
    width: 200px;
    height: 112px;
    margin: 2px auto 24px;
  }

  .fan::after {
    content: "";
    position: absolute;
    z-index: -1;
    bottom: -10px;
    left: 50%;
    width: 170px;
    height: 18px;
    margin-left: -85px;
    border-radius: 50%;
    background: var(--color-shadow-source);
    filter: blur(10px);
    opacity: 0.55;
  }

  .fan-cover {
    position: absolute;
    bottom: 0;
    left: 50%;
    width: 66px;
    margin-left: -33px;
    transform: rotate(var(--turn, 0deg)) translateX(var(--shift, 0));
    transform-origin: 50% 120%;
  }

  .fan-cover.is-left { --turn: -12deg; --shift: -36px; }
  .fan-cover.is-right { --turn: 12deg; --shift: 36px; }
  .is-pair .fan-cover.is-left { --turn: -8deg; --shift: -22px; }
  .is-pair .fan-cover.is-front { --turn: 8deg; --shift: 22px; }
  /* A 40px target in the place of an 18px line. */
  .downloads { justify-content: center; width: auto; margin: 9px auto 0; color: var(--ep-ink-1); }
  .downloads:hover { background: var(--ep-hover); }
</style>
