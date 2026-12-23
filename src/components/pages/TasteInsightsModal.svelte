<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import { currentAppLocale, formatAppDate, formatAppList } from "../../lib/i18n/format";
  import { genreDisplayLabel, tasteTagLabel } from "../../lib/recommendations/genreLabels";
  import type {
    RecommendationContentType,
    RecommendationItem,
    TasteProfile,
    TasteProfileSeedItem,
  } from "../../lib/recommendations/types";
  import { store } from "../../store/state.svelte";
  import { dropPoint, finishedPerMonth, lastReadByWork } from "../../lib/recommendations/readingInsights";
  import { mangaLibraryTimes } from "../../lib/library/sortTimes";
  import Dialog from "../ui/Dialog.svelte";

  interface Props {
    profile: TasteProfile;
    items: RecommendationItem[];
    contentType: "manga" | "novels";
    activity?: { chaptersRead: number; minutesRead: number | null; streakDays: number | null } | null;
    /** The works behind the profile, for the scores the reader gave. */
    seeds?: TasteProfileSeedItem[];
    /** Where the profile comes from, such as "From 142 comics and AniList". */
    source?: string;
    analyzing?: boolean;
    onAnalyze?: () => void;
    onClose: () => void;
  }

  let {
    profile,
    items,
    contentType,
    activity = null,
    seeds = [],
    source = "",
    analyzing = false,
    onAnalyze,
    onClose,
  }: Props = $props();

  const MONTHS = 12;
  /** The read log keeps its newest 5000 entries (store addHistory), so a full log may have lost older months. */
  const READ_LOG_LIMIT = 5000;
  const FINISHED_STATUSES = new Set(["completed", "finished", "publishing_finished"]);
  const FORMAT_LABEL_KEYS: Record<RecommendationContentType, string> = {
    manga: "taste.formatManga",
    manhwa: "taste.formatManhwa",
    manhua: "taste.formatManhua",
    novel: "taste.formatWebNovel",
    book: "taste.formatEbook",
  };

  const numberFormat = new Intl.NumberFormat(currentAppLocale());
  const decimalFormat = new Intl.NumberFormat(currentAppLocale(), { maximumFractionDigits: 1 });
  const percentFormat = new Intl.NumberFormat(currentAppLocale(), { style: "percent", maximumFractionDigits: 0 });

  const now = new Date();
  const yearStart = new Date(now.getFullYear(), 0, 1).getTime();

  const isComics = $derived(contentType === "manga");
  const works = $derived(isComics ? store.libraryMangaSnapshot : []);
  const readLog = $derived(isComics ? store.readLog : []);
  /** Completions plus the chapters only history knows about, such as those read on a paired device. */
  const reads = $derived.by(() => {
    const logged = new Set(readLog.map((entry) => entry.chapterId));
    return [...readLog, ...(isComics ? store.history.filter((entry) => !logged.has(entry.chapterId)) : [])];
  });
  const logStart = $derived(
    readLog.length < READ_LOG_LIMIT ? 0 : readLog.reduce((oldest, entry) => Math.min(oldest, entry.readAt), Infinity),
  );

  const totals = $derived.by(() => {
    const known = activity ?? {
      chaptersRead: store.readingStats.totalChaptersRead,
      minutesRead: store.readingStats.totalMinutesRead,
      streakDays: store.readingStats.currentStreakDays,
    };
    // The figures by month and year also count reads only history knows, so the total never falls below them.
    return { ...known, chaptersRead: Math.max(known.chaptersRead ?? 0, new Set(reads.map((entry) => entry.chapterId)).size) };
  });

  const months = $derived.by(() => {
    const list = Array.from({ length: MONTHS }, (_unused, index) => ({
      start: new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1 - index), 1).getTime(),
      chapters: new Set<number>(),
      works: new Set<number>(),
    }));
    for (const entry of reads) {
      const month = list.findLast((candidate) => candidate.start <= entry.readAt);
      month?.chapters.add(entry.chapterId);
      month?.works.add(entry.mangaId);
    }
    return list
      .filter((month) => month.start >= logStart)
      .map((month) => ({
        start: month.start,
        chapters: month.chapters.size,
        works: month.works.size,
        name: formatAppDate(month.start, { month: "long" }),
        short: formatAppDate(month.start, { month: "short" }),
      }));
  });
  const busiestMonth = $derived(Math.max(0, ...months.map((month) => month.chapters)));
  const monthScale = $derived(busiestMonth * 1.13);
  const monthLines = $derived.by(() => {
    if (!busiestMonth) return [];
    const rough = busiestMonth / 2.5;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = Math.max(1, [1, 2, 5, 10].map((factor) => factor * power).find((value) => value >= rough) ?? rough);
    return Array.from({ length: Math.floor(busiestMonth / step) + 1 }, (_unused, index) => index * step);
  });
  let hovered = $state<number | null>(null);

  const scores = $derived(seeds
    .filter((seed) => (seed.userRating ?? 0) > 0)
    .map((seed) => ((seed.userRating ?? 0) / (seed.userRatingMax || 10)) * 10));
  const averageScore = $derived(scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null);
  const scoreColumns = $derived.by(() => {
    const counts = Array.from({ length: 10 }, () => 0);
    for (const score of scores) counts[Math.min(10, Math.max(1, Math.round(score))) - 1] += 1;
    const most = Math.max(1, ...counts);
    return counts.map((count, index) => ({ score: index + 1, count, height: (count / most) * 80 }));
  });

  const lastReads = $derived(lastReadByWork(reads));
  const startedWorks = $derived(works.flatMap((manga) => {
    const total = manga.chapters?.totalCount ?? manga.chapterCount ?? 0;
    const unread = manga.unreadCount ?? total;
    if (total <= 0 || unread >= total) return [];
    const status = manga.status?.trim().toLowerCase().replace(/[\s-]+/g, "_") ?? "";
    return [{
      id: manga.id,
      total,
      unread,
      finished: unread === 0 && FINISHED_STATUSES.has(status),
      genres: manga.genre ?? [],
      lastReadAt: Math.max(lastReads.get(manga.id) ?? 0, mangaLibraryTimes(manga).lastReadAt),
    }];
  }));
  /** Works finished in each month of the chart, counted in the month of their last read. */
  const monthFinished = $derived(finishedPerMonth(startedWorks, months.map((month) => month.start)));
  const finishedShare = $derived(startedWorks.length
    ? startedWorks.filter((work) => work.finished).length / startedWorks.length
    : null);

  const stats = $derived.by(() => {
    const list: { id: string; value: string; unit?: string; label: string }[] = [];
    const thisYear = new Set(reads.filter((entry) => entry.readAt >= yearStart).map((entry) => entry.chapterId)).size;
    if (isComics && logStart <= yearStart) {
      list.push({ id: "chapters", value: numberFormat.format(thisYear), label: $_("taste.insights.chaptersThisYear") });
    } else {
      list.push({ id: "chapters", value: numberFormat.format(totals.chaptersRead), label: $_("taste.insights.chaptersRead") });
    }
    if (finishedShare !== null) {
      list.push({ id: "finished", value: percentFormat.format(finishedShare), label: $_("taste.insights.finishedShare") });
    }
    if (averageScore !== null) {
      list.push({ id: "score", value: decimalFormat.format(averageScore), unit: "/ 10", label: $_("taste.insights.averageScore") });
    }
    if (isComics) {
      const best = Math.max(store.readingStats.longestStreakDays, totals.streakDays ?? 0);
      list.push({
        id: "streak",
        value: numberFormat.format(best),
        label: $_(best === 1 ? "taste.insights.bestStreakOne" : "taste.insights.bestStreak"),
      });
    }
    return list;
  });
  const genres = $derived.by(() => {
    const top = [...profile.tagWeights.entries()]
      .filter(([, weight]) => weight > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const total = top.reduce((sum, [, weight]) => sum + weight, 0);
    return top.map(([tag, weight]) => ({
      tag,
      label: tasteTagLabel(tag, currentAppLocale()),
      share: weight / total,
      width: (weight / top[0][1]) * 85,
    }));
  });

  const authors = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const manga of works) {
      const name = manga.author?.trim();
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()]
      .filter(([, count]) => count > 1)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));
  });

  /** A translated sentence cut around the values that read in ink 1. */
  function sentence(id: string, key: string, strong: Record<string, string>, values: Record<string, string> = {}) {
    const marked = Object.fromEntries(Object.entries(strong).map(([name, value]) => [name, `\u0001${value}\u0001`]));
    return { id, parts: $_(key, { values: { ...values, ...marked } }).split("\u0001") };
  }

  const signals = $derived.by(() => {
    const list: { id: string; parts: string[] }[] = [];

    const byGenre = new Map<string, { started: number; finished: number }>();
    for (const work of startedWorks) {
      for (const genre of new Set(work.genres.map((value) => value.trim()).filter(Boolean))) {
        const count = byGenre.get(genre) ?? { started: 0, finished: 0 };
        count.started += 1;
        if (work.finished) count.finished += 1;
        byGenre.set(genre, count);
      }
    }
    const finishing = [...byGenre.entries()]
      .filter(([, count]) => count.started >= 5)
      .map(([genre, count]) => ({ genre, share: count.finished / count.started }))
      .sort((a, b) => b.share - a.share);
    if (finishing.length > 1 && finishing[0].share > finishing[1].share) {
      list.push(sentence("finishing", "taste.insights.signalFinishing", {
        share: percentFormat.format(finishing[0].share),
        genre: genreDisplayLabel(finishing[0].genre, currentAppLocale()),
      }));
    }

    const drop = dropPoint(startedWorks, now.getTime());
    if (drop) {
      list.push(sentence("drop", "taste.insights.signalDrop", {
        genre: genreDisplayLabel(drop.genre, currentAppLocale()),
      }, { chapter: numberFormat.format(drop.chapter) }));
    }

    const quarters = [0, 0, 0, 0];
    for (const entry of readLog) quarters[Math.floor(new Date(entry.readAt).getHours() / 6)] += 1;
    const quarter = quarters.findIndex((count) => count > readLog.length / 2);
    if (readLog.length >= 20 && quarter >= 0) {
      const hour = (value: number) => formatAppDate(new Date(2000, 0, 1, value), { hour: "numeric" });
      list.push(sentence("hours", "taste.insights.signalHours", { from: hour(quarter * 6), to: hour(quarter * 6 + 6) }));
    }

    const formats = [...profile.contentTypeWeights.entries()].filter(([, weight]) => weight > 0).sort((a, b) => b[1] - a[1]);
    const formatTotal = formats.reduce((sum, [, weight]) => sum + weight, 0);
    if (formats.length > 0) {
      list.push(sentence("formats", "taste.insights.signalFormats", {
        formats: formatAppList(formats.slice(0, 3)
          .map(([format, weight]) => `${$_(FORMAT_LABEL_KEYS[format])} ${percentFormat.format(weight / formatTotal)}`)),
      }));
    }

    if (profile.negativeTags.length > 0) {
      list.push(sentence("shownLess", "taste.insights.signalShownLess", {
        genres: formatAppList(profile.negativeTags.slice(0, 3).map((tag) => tasteTagLabel(tag, currentAppLocale()))),
      }));
    }

    if (totals.minutesRead) {
      const inHours = totals.minutesRead >= 60;
      list.push(sentence("totals", "taste.insights.signalTotals", {
        time: new Intl.NumberFormat(currentAppLocale(), {
          style: "unit",
          unit: inHours ? "hour" : "minute",
          unitDisplay: "long",
          maximumFractionDigits: 0,
        }).format(inHours ? totals.minutesRead / 60 : totals.minutesRead),
      }, { chapters: numberFormat.format(totals.chaptersRead) }));
    }
    return list;
  });

  /** What the picks on screen scored on average, by factor. */
  const picksLine = $derived.by(() => {
    if (!items.length) return "";
    const average = (read: (item: RecommendationItem) => number) =>
      percentFormat.format(items.reduce((sum, item) => sum + read(item), 0) / items.length);
    return $_("taste.insights.picksScore", {
      values: {
        taste: average((item) => item.breakdown.personalRatingAffinity),
        trackers: average((item) => item.breakdown.trackerConsensus),
        trends: average((item) => item.breakdown.trendingVelocity),
        novelty: average((item) => item.breakdown.novelty),
      },
    });
  });

  function chaptersLabel(count: number) {
    return $_(count === 1 ? "taste.insights.chapterOne" : "taste.insights.chapters", { values: { count: numberFormat.format(count) } });
  }

  function worksLabel(count: number) {
    return $_(count === 1 ? "taste.insights.workOne" : "taste.insights.works", { values: { count: numberFormat.format(count) } });
  }

  const lede = $derived($_("taste.insights.lede", {
    values: { source: source || $_("browse.taste.from", { values: { works: worksLabel(profile.seedCount) } }) },
  }));
</script>

<Dialog title={$_("taste.insights.title")} {lede} size="wide" onclose={onClose} footer={picksLine || onAnalyze ? footer : undefined}>
  <div class="stats">
    {#each stats as stat (stat.id)}
      <div>
        <b>{stat.value}{#if stat.unit}<small>{stat.unit}</small>{/if}</b>
        <span>{stat.label}</span>
      </div>
    {/each}
  </div>

  {#if busiestMonth > 0 || scores.length > 0}
    <div class={["charts", !(busiestMonth > 0 && scores.length > 0) && "is-single"]}>
      {#if busiestMonth > 0}
        <section>
          <h3>
            {$_("taste.insights.chaptersChart")}
            <span>{$_("taste.insights.chaptersRange", { values: { count: months.length, month: months[months.length - 1].name } })}</span>
          </h3>
          <div class="plot">
            {#each monthLines as line (line)}
              <div class="gridline" style:bottom="{(line / monthScale) * 100}%"><span>{numberFormat.format(line)}</span></div>
            {/each}
            <div class="columns" role="presentation" onpointerleave={() => (hovered = null)}>
              {#each months as month, index (month.start)}
                <div
                  class={["column", index === months.length - 1 && "is-partial", hovered === index && "is-hovered"]}
                  role="img"
                  aria-label="{month.name}: {chaptersLabel(month.chapters)}, {worksLabel(month.works)}"
                  onpointerenter={() => (hovered = index)}
                >
                  <i style:height="{(month.chapters / monthScale) * 100}%"></i>
                </div>
              {/each}
            </div>
            {#if hovered !== null && months[hovered]}
              {@const month = months[hovered]}
              {@const isLate = hovered > months.length * 0.6}
              <div
                class={["tip", isLate && "is-late"]}
                aria-hidden="true"
                style:--at="{((isLate ? months.length - hovered - 0.5 : hovered + 0.5) / months.length) * 100}%"
                style:bottom="clamp(0px, {(month.chapters / monthScale) * 100}% - 38px, 100% - 50px)"
              >
                <b>{month.name} · {chaptersLabel(month.chapters)}</b>{monthFinished[hovered] ? $_("taste.insights.worksFinished", { values: { works: worksLabel(month.works), count: numberFormat.format(monthFinished[hovered]) } }) : worksLabel(month.works)}
              </div>
            {/if}
          </div>
          <div class="axis" aria-hidden="true">
            {#each months as month, index (month.start)}
              <span class={[hovered === index && "is-hovered"]}>{month.short}</span>
            {/each}
          </div>
        </section>
      {/if}
      {#if scores.length > 0}
        <section class="scores">
          <h3>
            {$_("taste.insights.scoresChart")}
            <span>{$_("taste.insights.scoresRated", { values: { count: numberFormat.format(scores.length) } })}</span>
          </h3>
          <div class="plot">
            <div class="gridline" style:bottom="0"></div>
            <div class="columns">
              {#each scoreColumns as column (column.score)}
                <div class="column" role="img" aria-label="{column.score}/10: {worksLabel(column.count)}">
                  <i style:height="{column.height}%"></i>
                </div>
              {/each}
            </div>
          </div>
          <div class="axis" aria-hidden="true">
            {#each scoreColumns as column (column.score)}<span>{column.score}</span>{/each}
          </div>
        </section>
      {/if}
    </div>
  {/if}

  <div class={["lists", !authors.length && "is-pair"]}>
    <section>
      <h3>{$_("taste.insights.genres")}{#if genres.length}<span>{$_("taste.insights.genresNote")}</span>{/if}</h3>
      {#each genres as genre (genre.tag)}
        <div class="genre">
          <span class="ep-trunc" title={genre.label}>{genre.label}</span>
          <span class="track"><i style:width="{genre.width}%"></i></span>
          <span class="share">{percentFormat.format(genre.share)}</span>
        </div>
      {:else}
        <p class="empty">{$_("ui_noTagsFoundAddMoreRatingsToWarm")}</p>
      {/each}
    </section>
    {#if authors.length}
      <section>
        <h3>{$_("taste.insights.authors")}</h3>
        {#each authors as author (author.name)}
          <div class="author">
            <span class="name ep-trunc" title={author.name}>{author.name}</span>
            <span class="count">{worksLabel(author.count)}</span>
          </div>
        {/each}
      </section>
    {/if}
    {#if signals.length}
      <section>
        <h3>{$_("taste.insights.signals")}</h3>
        <ul>
          {#each signals as signal (signal.id)}
            <li>
              {#each signal.parts as part, index (index)}{#if index % 2}<b>{part}</b>{:else}{part}{/if}{/each}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
</Dialog>

{#snippet footer()}
  {#if picksLine}<p class="ep-dlg__note">{picksLine}</p>{/if}
  {#if onAnalyze}
    <button type="button" class="ep-btn ep-btn--ghost" disabled={analyzing} onclick={onAnalyze}>
      {analyzing ? $_("browse.taste.analyzingLibrary") : $_("taste.insights.analyzeAgain")}
    </button>
  {/if}
{/snippet}

<style>
  h3 {
    display: flex;
    align-items: baseline;
    margin: 0 0 12px;
    color: var(--ep-ink-3);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  h3 span {
    margin-left: auto;
    font-weight: 400;
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 24px;
    margin-top: 24px;
  }

  .stats b {
    display: block;
    color: var(--ep-ink-1);
    font-size: 24px;
    font-weight: 600;
    line-height: 30px;
  }

  .stats small {
    margin-left: 4px;
    color: var(--ep-ink-3);
    font-size: 14px;
    font-weight: 500;
    line-height: 0;
  }

  .stats span {
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 18px;
  }

  .charts {
    display: grid;
    grid-template-columns: 2fr 1fr;
    column-gap: 44px;
    margin-top: 30px;
  }

  .charts.is-single { grid-template-columns: 1fr; }

  .plot {
    position: relative;
    height: 128px;
    margin-left: 34px;
  }

  .scores .plot,
  .scores .axis { margin-left: 0; }

  .gridline {
    position: absolute;
    right: 0;
    left: 0;
    height: 1px;
    background: var(--ep-line);
  }

  .gridline span {
    position: absolute;
    top: -7px;
    right: calc(100% + 8px);
    color: var(--ep-ink-3);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    line-height: 18px;
  }

  .columns {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: flex-end;
  }

  .column {
    position: relative;
    display: flex;
    flex: 1;
    align-items: flex-end;
    justify-content: center;
    height: 100%;
  }

  .column i {
    position: relative;
    width: 22px;
    border-start-start-radius: var(--ep-radius-control-thumb);
    border-start-end-radius: var(--ep-radius-control-thumb);
    background: var(--ep-accent);
  }

  .scores .column i { width: 14px; }
  .column.is-partial i { background: var(--ep-cal-1); }
  .column:not(.is-hovered, .is-partial) i { opacity: var(--component-taste-insights-gauge-opacity); }

  .axis {
    display: flex;
    margin: 8px 0 0 34px;
  }

  .axis span {
    flex: 1;
    color: var(--ep-ink-3);
    font-size: 11px;
    line-height: 18px;
    text-align: center;
  }

  .axis .is-hovered { color: var(--ep-ink-1); }

  .tip {
    position: absolute;
    left: calc(var(--at) + 18px);
    padding: 8px 10px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-win-hair), var(--ep-win-fill);
    box-shadow: var(--ep-shadow-overlay);
    color: var(--ep-ink-2);
    font-size: 12px;
    line-height: 17px;
    white-space: nowrap;
    pointer-events: none;
  }

  .tip.is-late {
    right: calc(var(--at) + 18px);
    left: auto;
  }

  .tip b {
    display: block;
    color: var(--ep-ink-1);
    font-weight: 600;
  }

  .lists {
    display: grid;
    grid-template-columns: 1.25fr 1fr 1.25fr;
    column-gap: 44px;
    margin-top: 30px;
  }

  .lists.is-pair { grid-template-columns: 1fr 1fr; }
  .lists section { min-width: 0; }

  .genre {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr) 34px;
    column-gap: 12px;
    align-items: center;
    height: 28px;
    color: var(--ep-ink-2);
    font-size: 14px;
  }

  .track {
    height: 5px;
    border-radius: var(--ep-radius-control-thumb);
    background: var(--ep-track);
    overflow: hidden;
  }

  .track i {
    display: block;
    height: 100%;
    background: var(--ep-accent);
  }

  .share {
    color: var(--ep-ink-3);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .empty {
    margin: 0;
    color: var(--ep-ink-2);
    font-size: 14px;
    line-height: 20px;
  }

  .author {
    display: flex;
    gap: 10px;
    align-items: baseline;
    height: 28px;
  }

  .name {
    font-family: var(--ep-font-display);
    font-size: 16px;
    font-weight: 500;
    line-height: 22px;
  }

  .count {
    margin-left: auto;
    color: var(--ep-ink-3);
    font-size: 13px;
    white-space: nowrap;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    position: relative;
    padding-left: 16px;
    color: var(--ep-ink-2);
    font-size: 14px;
    line-height: 20px;
  }

  li + li { margin-top: 9px; }

  li::before {
    position: absolute;
    top: 8px;
    left: 0;
    width: 4px;
    height: 4px;
    border-radius: var(--ep-radius-control-thumb);
    background: var(--ep-accent);
    content: "";
  }

  li b {
    color: var(--ep-ink-1);
    font-weight: 500;
  }
</style>
