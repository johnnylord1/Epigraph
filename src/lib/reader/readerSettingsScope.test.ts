import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PROSE_READER_SETTING_KEYS,
  READER_BRIGHTNESS_SETTING_KEY,
  syncSharedProseReaderSettings,
  seedSplitReaderSettings,
} from "./readerSettingsScope";

function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("per-reader settings", () => {
  it("seeds book and novel keys from the old shared values without overwriting", () => {
    const legacy = {
      readerZoom: 0.6,
      readerBrightness: 0.4,
      proseReaderFontSize: 22,
      proseReaderTheme: "sepia",
      proseReaderFullWidth: true,
    };
    const seeded = seedSplitReaderSettings(legacy) as Record<string, unknown>;
    expect(seeded).toMatchObject({
      bookReaderZoom: 0.6,
      novelReaderBrightness: 0.4,
      bookReaderBrightness: 0.4,
      bookProseReaderFontSize: 22,
      bookProseReaderTheme: "sepia",
      bookProseReaderFullWidth: true,
    });
    expect(legacy).not.toHaveProperty("bookReaderZoom");

    const fromOldBookKeys = seedSplitReaderSettings({
      bookProseReaderFontSize: 24,
      bookReaderBrightness: 0.65,
    }) as Record<string, unknown>;
    expect(fromOldBookKeys).toMatchObject({
      proseReaderFontSize: 24,
      bookProseReaderFontSize: 24,
      novelReaderBrightness: 0.65,
      bookReaderBrightness: 0.65,
    });

    const alreadyShared = { readerBrightness: 0.4, novelReaderBrightness: 0.9, bookReaderBrightness: 0.9 };
    expect(seedSplitReaderSettings(alreadyShared)).toBe(alreadyShared);
  });

  it("shares novel and book prose settings and brightness while keeping manga independent", () => {
    expect(new Set(Object.values(READER_BRIGHTNESS_SETTING_KEY))).toEqual(new Set(["readerBrightness", "novelReaderBrightness"]));

    const fromBook = syncSharedProseReaderSettings({
      bookProseReaderFontSize: 24,
      bookProseReaderTheme: "sepia",
      bookReaderBrightness: 0.6,
      readerBrightness: 0.3,
    }) as Record<string, unknown>;
    expect(fromBook).toMatchObject({
      proseReaderFontSize: 24,
      bookProseReaderFontSize: 24,
      proseReaderTheme: "sepia",
      bookProseReaderTheme: "sepia",
      novelReaderBrightness: 0.6,
      bookReaderBrightness: 0.6,
      readerBrightness: 0.3,
    });

    const fromNovel = syncSharedProseReaderSettings({
      proseReaderFontSize: 20,
      novelReaderBrightness: 0.8,
    }) as Record<string, unknown>;
    expect(fromNovel.bookProseReaderFontSize).toBe(20);
    expect(fromNovel.bookReaderBrightness).toBe(0.8);
  });

  it("leaves book text alone while books keep their own text settings", () => {
    const own = { bookOwnTextSettings: true, proseReaderFontSize: 20, bookProseReaderFontSize: 26, novelReaderBrightness: 0.8 };
    expect(syncSharedProseReaderSettings(own)).toMatchObject({
      proseReaderFontSize: 20,
      bookProseReaderFontSize: 26,
      bookReaderBrightness: 0.8,
    });
    expect(syncSharedProseReaderSettings({ bookProseReaderFontSize: 26 }, true)).toEqual({ bookProseReaderFontSize: 26 });
  });

  it("keeps comics independent while both prose readers use the shared settings", () => {
    const book = source("src/components/reader/BookReader.svelte");
    expect(book).not.toMatch(/\breaderZoom\b/);
    expect(book).toContain('readerKind="book"');

    const novel = source("src/components/reader/NovelReader.svelte");
    expect(novel).toContain('readerKind="novel"');

    const manga = source("src/components/reader/Reader.svelte");
    expect(manga).not.toMatch(/\b(bookReaderZoom|bookProseReader\w+|proseReader\w+)\b/);
    expect(manga).toContain('readerKind="manga"');

    const hud = source("src/components/reader/ReaderHud.svelte");
    expect(hud).not.toContain("store.settings.readerBrightness");
    expect(hud).toContain("READER_BRIGHTNESS_SETTING_KEY[readerKind]");
  });

  it("syncs shared prose aliases within each profile", () => {
    const state = source("src/store/state.svelte.ts");
    for (const key of [
      "bookReaderZoom",
      "novelReaderBrightness",
      "bookReaderBrightness",
      ...Object.values(PROSE_READER_SETTING_KEYS.book),
    ]) {
      expect(state).toContain(`  "${key}",`);
    }
    expect(state).toContain("...seedSplitReaderSettings(saved?.settings ?? {})");
    expect(state).toContain("patch = syncSharedProseReaderSettings(patch, ownText)");
    expect(state).toContain("syncSharedProseReaderSettings(seedSplitReaderSettings(rawSettings as Record<string, unknown>))");
    expect(state).toContain("persist({ settings: sanitizeSettingsForPersistence(this.settings) }, { immediate: true })");
    expect(state).toContain("this.runtimeResolvedLocalProfileId ?? resolveSettingsProfileId(merged)");

    const detached = source("src/components/reader/DetachedReaderApp.svelte");
    expect(detached.lastIndexOf("store.runtimeResolvedLocalProfileId = context.runtimeResolvedLocalProfileId")).toBeLessThan(
      detached.lastIndexOf("store.adoptPersistedReaderState()"),
    );
  });
});
