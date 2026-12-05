package yokai.domain.ui.settings

import dev.icerock.moko.resources.StringResource
import eu.kanade.tachiyomi.core.preference.Preference
import eu.kanade.tachiyomi.core.preference.PreferenceStore
import eu.kanade.tachiyomi.core.preference.getEnum
import eu.kanade.tachiyomi.data.preference.PreferenceKeys
import eu.kanade.tachiyomi.ui.reader.settings.OrientationType
import eu.kanade.tachiyomi.ui.reader.viewer.pager.PagerConfig
import epigraph.books.reader.mirroredTo
import epigraph.reader.EdgeBrightnessConfig
import yokai.i18n.MR
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

private val DEFAULT_NOVEL_REGEX_RULES: String by lazy {
    val rules = listOf(
        eu.kanade.presentation.reader.settings.RegexReplacement(
            title = "Strip 'visit/read at <site>' lines",
            pattern = "(?im)^.*\\b(?:visit|please\\s+visit|continue\\s+reading|read\\s+more|read\\s+chapter|find\\s+(?:this|next)|update\\s+fastest|fastest\\s+update|bookmark|browse)\\b[^\\n]*\\b[a-z0-9][\\w-]*\\.(?:com|net|org|io|co|xyz|me|info|us|app)\\b[^\\n]*$",
            replacement = "",
            enabled = false,
        ),
        eu.kanade.presentation.reader.settings.RegexReplacement(
            title = "Strip 'Source: <url>' attributions",
            pattern = "(?im)^\\s*(?:source|origin(?:al)?|website|site|link|raw|tl|trans(?:lation)?)\\s*[:\\uFF1A][^\\n]+$",
            replacement = "",
            enabled = false,
        ),
        eu.kanade.presentation.reader.settings.RegexReplacement(
            title = "Strip Patreon / Ko-fi / donation calls",
            pattern = "(?im)^.*\\b(?:patreon|ko[- ]?fi|paypal|donat(?:e|ion)|support\\s+(?:us|me)|consider\\s+supporting)\\b[^\\n]*$",
            replacement = "",
            enabled = false,
        ),
        eu.kanade.presentation.reader.settings.RegexReplacement(
            title = "Strip standalone domain lines",
            pattern = "(?im)^\\s*(?:https?://)?(?:www\\.)?[a-z0-9][\\w-]*\\.(?:com|net|org|io|co|xyz|me|info)\\b\\S*\\s*$",
            replacement = "",
            enabled = false,
        ),
    )
    kotlinx.serialization.json.Json.encodeToString(rules)
}

class ReaderPreferences(private val preferenceStore: PreferenceStore) {
    fun cutoutShort() = preferenceStore.getBoolean("cutout_short", true)

    fun pagerCutoutBehavior() = preferenceStore.getEnum(PreferenceKeys.pagerCutoutBehavior, CutoutBehaviour.IGNORE)

    fun landscapeCutoutBehavior() = preferenceStore.getEnum("landscape_cutout_behavior", LandscapeCutoutBehaviour.HIDE)

    /** Paged reader page-turn style, an index of [epigraph.reader.PageTransitions] styles (slide by default). */
    fun pageTransitionStyle() = preferenceStore.getInt("epigraph_page_transition_style", 0)

    /** Paged reader page-turn speed: 0 slow, 1 normal, 2 fast. */
    fun pageTransitionSpeed() = preferenceStore.getInt("epigraph_page_transition_speed", 1)

    enum class CutoutBehaviour(val titleResId: StringResource) {
        HIDE(MR.strings.pad_cutout_areas),  // Similar to CUTOUT_MODE_NEVER / J2K's pad
        SHOW(MR.strings.start_past_cutout), // Similar to CUTOUT_MODE_SHORT_EDGES / J2K's start past
        IGNORE(MR.strings.cutout_ignore),   // Similar to CUTOUT_MODE_DEFAULT / J2K's ignore
        ;

        companion object {
            fun migrate(oldValue: Int) =
                when (oldValue) {
                    PagerConfig.CUTOUT_PAD -> CutoutBehaviour.HIDE
                    PagerConfig.CUTOUT_IGNORE -> CutoutBehaviour.IGNORE
                    else -> CutoutBehaviour.SHOW
                }
        }
    }

    enum class LandscapeCutoutBehaviour(val titleResId: StringResource) {
        HIDE(MR.strings.pad_cutout_areas),  // Similar to CUTOUT_MODE_NEVER / J2K's pad
        DEFAULT(MR.strings.cutout_ignore),  // Similar to CUTOUT_MODE_SHORT_EDGES / J2K's ignore
        ;

        companion object {
            fun migrate(oldValue: Int) =
                when (oldValue) {
                    0 -> LandscapeCutoutBehaviour.HIDE
                    else -> LandscapeCutoutBehaviour.DEFAULT
                }
        }
    }

    fun webtoonDoubleTapZoomEnabled() = preferenceStore.getBoolean("pref_enable_double_tap_zoom_webtoon", true)

    fun debugMode() = preferenceStore.getBoolean("pref_enable_reader_debug_mode", false)

    // region Novel
    val novelFontSize: Preference<Int> = preferenceStore.getInt("pref_novel_font_size", 16).mirroredTo(
        preferenceStore.getFloat("aethon_epub_font_scale", 1.0f),
    ) { (it / 16f).coerceIn(0.75f, 2.0f) }
    val novelFontFamily: Preference<String> = preferenceStore.getString("pref_novel_font_family", "sans-serif").mirroredTo(
        preferenceStore.getString("aethon_epub_font_family", "sans-serif"),
    ) { family -> when (family.lowercase()) {
        "serif", "georgia, serif", "times new roman, serif" -> "serif"
        "monospace" -> "monospace"
        else -> "sans-serif"
    } }
    val novelTheme: Preference<String> = preferenceStore.getString("pref_novel_theme", "app").mirroredTo(
        preferenceStore.getString("aethon_epub_theme", "system"),
    ) { theme -> when (theme) { "app", "custom" -> "system"; "black" -> "oled"; else -> theme } }
    val novelLineHeight: Preference<Float> = preferenceStore.getFloat("pref_novel_line_height", 1.6f).mirroredTo(
        preferenceStore.getFloat("aethon_epub_line_height", 1.6f),
    ) { it }
    val novelTextAlign: Preference<String> = preferenceStore.getString("pref_novel_text_align", "left").mirroredTo(
        preferenceStore.getString("aethon_epub_text_align", "left"),
    ) { if (it == "justify") "justified" else it }
    // Auto-scroll speed: 1..50 (Phase B #4). Stored as a small int that's multiplied by
    // a per-frame px/sec factor inside the WebView's rAF loop. Default 15 keeps the prior
    // "comfortable but a bit fast" feel after the cap was raised 5×; the previous clamp
    // forced anything above 10 down anyway.
    val novelAutoScrollSpeed: Preference<Int> = preferenceStore.getInt("pref_novel_auto_scroll_speed", 15)
    val novelVolumeKeysScroll: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_volume_keys_scroll", false).mirroredTo(
        preferenceStore.getBoolean("aethon_book_reader_volume_keys", false),
    ) { it }
    val novelTapToScroll: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_tap_to_scroll", false)
    // Double-tap and long-press actions, both routed through NovelTapAction.dispatch.
    // Defaults: double-tap toggles the menu (matches single-tap MENU region) so users get
    // a discoverable affordance; long-press defaults to NONE so the WebView's native
    // text-selection behaviour is preserved out of the box.
    val novelDoubleTapAction: Preference<Int> = preferenceStore.getInt(
        "pref_novel_double_tap_action",
        epigraph.novel.reader.NovelTapAction.TOGGLE_MENU.ordinal,
    ).mirroredTo(preferenceStore.getInt("epigraph_book_double_tap_action", epigraph.novel.reader.NovelTapAction.TOGGLE_MENU.ordinal)) { it }
    val novelLongTapAction: Preference<Int> = preferenceStore.getInt(
        "pref_novel_long_tap_action",
        epigraph.novel.reader.NovelTapAction.NONE.ordinal,
    ).mirroredTo(preferenceStore.getInt("epigraph_book_long_tap_action", epigraph.novel.reader.NovelTapAction.NONE.ordinal)) { it }
    val novelTextSelectable: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_text_selectable", true)

    // Block media elements (images, videos) in WebView and TextView readers
    val novelBlockMedia: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_block_media", false)

    // Font color (stored as ARGB int, 0 means use theme default)
    // Note: 0xFFFFFFFF (white) = -1 as signed int, so 0 is used as the "unset" marker
    val novelFontColor: Preference<Int> = preferenceStore.getInt("pref_novel_font_color", 0)

    // Background color (stored as ARGB int, 0 means use theme default)
    val novelBackgroundColor: Preference<Int> = preferenceStore.getInt("pref_novel_background_color", 0)

    // Paragraph indentation in em units (0 = no indent, default 2em)
    val novelParagraphIndent: Preference<Float> = preferenceStore.getFloat("pref_novel_paragraph_indent", 0f)

    // Margin preferences (in dp)
    val novelMarginLeft: Preference<Int> = preferenceStore.getInt("pref_novel_margin_left", 16)
    val novelMarginRight: Preference<Int> = preferenceStore.getInt("pref_novel_margin_right", 16)
    val novelMarginTop: Preference<Int> = preferenceStore.getInt("pref_novel_margin_top", 50)
    val novelMarginBottom: Preference<Int> = preferenceStore.getInt("pref_novel_margin_bottom", 16)
    // Toggled by the chapters-sheet "crop borders" button while a novel viewer is active.
    // When true, the four margin prefs above are read as 0 by the viewers without being mutated;
    // toggling back off restores the saved values.
    val novelMarginsCropped: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_margins_cropped", false).mirroredTo(
        preferenceStore.getBoolean("epigraph_book_margins_cropped", false),
    ) { it }

    // novelRenderingMode preference removed in viewer consolidation: novels render via WebView
    // only. The legacy `pref_novel_rendering_mode` key may still exist in users' prefs storage
    // but is no longer read anywhere; leaving it orphaned is preferable to a destructive
    // migration on first launch.

    // EPUB specific toggles
    val enableEpubStyles: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_enable_epub_css", true)
    val enableEpubJs: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_enable_epub_js", false)
    // Let source/EPUB CSS win — when on, skip the `!important` overrides and don't force the font.
    val novelSourceCssPriority: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_source_css_priority", false)

    // Infinite scroll - automatically load next/previous chapters. Epigraph's continuous-scroll
    // is core (always-on in the viewer); the key is ported verbatim for tsundoku migration
    // compat and is honored only as an explicit user override of continuous loading.
    val novelInfiniteScroll: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_infinite_scroll", false)

    // Keep chapters loaded in DOM during continuous scroll (0 = unlimited; >0 caps the window).
    val novelKeepChaptersLoaded: Preference<Int> = preferenceStore.getInt("pref_novel_keep_chapters_loaded", 0)

    // Moon+ Reader style gesture: a vertical drag on the left edge adjusts brightness.
    // Shared by the manga, novel, EPUB and PDF readers.
    val edgeBrightnessSwipe: Preference<Boolean> = preferenceStore.getBoolean("pref_reader_brightness_edge_swipe", true)
    val edgeBrightnessWidthPercent: Preference<Int> = boundedInt("pref_reader_brightness_edge_width_percent", 100, 50..250)
    val edgeBrightnessHeightPercent: Preference<Int> = boundedInt("pref_reader_brightness_edge_height_percent", 88, 30..100)
    val edgeBrightnessVerticalPosition: Preference<Int> = boundedInt("pref_reader_brightness_edge_vertical_position", 1, 0..2)
    val edgeBrightnessRangePercent: Preference<Int> = boundedInt("pref_reader_brightness_edge_range_percent", 80, 25..150)
    val edgeBrightnessSide: Preference<Int> = boundedInt("pref_reader_brightness_edge_side", 0, 0..1)

    fun edgeBrightnessConfig() = EdgeBrightnessConfig(
        widthPercent = edgeBrightnessWidthPercent.get(),
        heightPercent = edgeBrightnessHeightPercent.get(),
        verticalPosition = edgeBrightnessVerticalPosition.get(),
        rangePercent = edgeBrightnessRangePercent.get(),
        side = edgeBrightnessSide.get(),
    )

    fun resetEdgeBrightnessSettingsToDefaults() {
        edgeBrightnessSwipe.set(true)
        edgeBrightnessWidthPercent.set(100)
        edgeBrightnessHeightPercent.set(88)
        edgeBrightnessVerticalPosition.set(1)
        edgeBrightnessRangePercent.set(80)
        edgeBrightnessSide.set(0)
    }

    // Custom brightness for novel reader
    val novelCustomBrightness: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_custom_brightness", false).mirroredTo(
        preferenceStore.getBoolean("aethon_book_brightness_enabled", false),
    ) { it }

    private fun boundedInt(key: String, default: Int, range: IntRange): Preference<Int> {
        val raw = preferenceStore.getInt(key, default)
        return object : Preference<Int> {
            override fun key() = raw.key()
            override fun get() = raw.get().coerceIn(range)
            override fun set(value: Int) = raw.set(value.coerceIn(range))
            override fun isSet() = raw.isSet()
            override fun delete() = raw.delete()
            override fun defaultValue() = default
            override fun changes(): Flow<Int> = raw.changes().map { it.coerceIn(range) }
            override fun stateIn(scope: CoroutineScope): StateFlow<Int> =
                changes().stateIn(scope, SharingStarted.Eagerly, get())
        }
    }

    // Brightness value for novel reader (-75 to 100, 0 = system)
    val novelCustomBrightnessValue: Preference<Int> = preferenceStore.getInt("pref_novel_custom_brightness_value", 0).mirroredTo(
        preferenceStore.getInt("aethon_book_brightness_value", 0),
    ) { it }
    val novelColorFilter: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_color_filter", false).mirroredTo(
        preferenceStore.getBoolean("aethon_book_filter_enabled", false),
    ) { it }
    val novelColorFilterValue: Preference<Int> = preferenceStore.getInt("pref_novel_color_filter_value", 0).mirroredTo(
        preferenceStore.getInt("aethon_book_filter_value", 0),
    ) { it }
    val novelColorFilterMode: Preference<Int> = preferenceStore.getInt("pref_novel_color_filter_mode", 0).mirroredTo(
        preferenceStore.getInt("aethon_book_filter_mode", 0),
    ) { it }
    val novelGrayscale: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_grayscale", false).mirroredTo(
        preferenceStore.getBoolean("aethon_book_filter_grayscale", false),
    ) { it }
    val novelInvertedColors: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_inverted_colors", false).mirroredTo(
        preferenceStore.getBoolean("aethon_book_filter_inverted", false),
    ) { it }

    // Auto-load next chapter at percentage (legacy 0 may exist; treated as default)
    val novelAutoLoadNextChapterAt: Preference<Int> = preferenceStore.getInt("pref_novel_auto_load_next_at", 95)

    // Mark chapter as read when progress reaches this percentage
    val novelMarkAsReadThreshold: Preference<Int> = preferenceStore.getInt("pref_novel_mark_read_threshold", 95)

    // If enabled, chapters that fully fit in the viewport are marked read immediately.
    val novelMarkShortChapterAsRead: Preference<Boolean> =
        preferenceStore.getBoolean("pref_novel_mark_short_chapter_read", true)

    // Custom CSS/JS stored as JSON array of {title, code} objects
    val novelCustomCss: Preference<String> = preferenceStore.getString("pref_novel_custom_css", "")
    val novelCustomJs: Preference<String> = preferenceStore.getString("pref_novel_custom_js", "")
    val novelCustomCssSnippets: Preference<String> = preferenceStore.getString("pref_novel_css_snippets", "[]")
    val novelCustomJsSnippets: Preference<String> = preferenceStore.getString("pref_novel_js_snippets", "[]")

    // Regex find/replace rules stored as JSON array of {title, pattern, replacement, enabled, isRegex}
    // Applied to chapter HTML content before rendering in both WebView and TextView modes
    val novelRegexReplacements: Preference<String> = preferenceStore.getString("pref_novel_regex_replacements", DEFAULT_NOVEL_REGEX_RULES)

    // Saved global STYLE presets: JSON array of {name, values:{prefKey:stringValue}} where values
    // only hold purely-visual style prefs (see NovelStylePresetManager.STYLE_KEYS). Applying a preset
    // writes each value back to its real pref so NovelWebViewPreferenceObserver re-styles live.
    val novelStylePresets: Preference<String> = preferenceStore.getString("pref_novel_style_presets", "[]")

    // NFKC + combining-mark + zero-width strip applied before regex rules. Catches stylised
    // Unicode obfuscation (𝒇𝓻𝓮𝓮 → free, ｆｒｅｅ → free) so a plain `freewebnovel\.com` rule matches.
    val novelTextNormalize: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_text_normalize", true)

    // Strip ALL non-ASCII after normalisation. Off by default — destroys CJK content.
    val novelTextAggressiveCleanup: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_text_aggressive_cleanup", false)

    // Show progress slider in novel reader (allows scrolling to position in current chapter)
    val novelShowProgressSlider: Preference<Boolean> = preferenceStore.getBoolean(
        "pref_novel_show_progress_slider",
        true,
    )

    // Legacy 3x3 slider position retained for rollback compatibility. The active HUD now uses
    // the shared vertical-mode, height and side preferences from PreferencesHelper.
    val novelProgressSliderPosition: Preference<String> = preferenceStore.getString(
        "pref_novel_progress_slider_position",
        "bottom-center",
    )

    // Show the platform vertical scrollbar in novel readers.
    val novelVerticalScrollbar: Preference<Boolean> = preferenceStore.getBoolean(
        "pref_novel_vertical_scrollbar",
        false,
    )

    // Vertical scrollbar side in novel readers: "left" or "right".
    val novelVerticalScrollbarPosition: Preference<String> = preferenceStore.getString(
        "pref_novel_vertical_scrollbar_position",
        "right",
    )

    // Vertical progress slider height mode: "half" or "full".
    val novelVerticalProgressSliderSize: Preference<String> = preferenceStore.getString(
        "pref_novel_vertical_progress_slider_size",
        "half",
    )

    // Hide chapter title in novel content
    val novelHideChapterTitle: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_hide_chapter_title", false)

    // Force lowercase for all chapter content
    val novelForceTextLowercase: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_force_lowercase", false)

    // Auto-split text after X words until punctuation mark (0 = disabled)
    val novelAutoSplitText: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_auto_split_text", false)
    val novelAutoSplitWordCount: Preference<Int> = preferenceStore.getInt("pref_novel_auto_split_word_count", 50)

    // Use source's original fonts (don't force a specific font family)
    val novelUseOriginalFonts: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_use_original_fonts", false)

    // Keep screen on while reading
    val novelKeepScreenOn: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_keep_screen_on", false).mirroredTo(
        preferenceStore.getBoolean("aethon_book_reader_keep_screen_on", false),
    ) { it }

    /** Fullscreen for prose readers, kept separate from the comic fullscreen preference. */
    val novelFullscreen: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_fullscreen", true).mirroredTo(
        preferenceStore.getBoolean("aethon_book_reader_fullscreen", true),
    ) { it }

    // Paragraph spacing (additional space between paragraphs in em units)
    val novelParagraphSpacing: Preference<Float> = preferenceStore.getFloat("pref_novel_paragraph_spacing", 0.5f).mirroredTo(
        preferenceStore.getFloat("aethon_epub_paragraph_spacing", 0.5f),
    ) { it }

    // Swipe navigation - swipe left/right to change chapters
    val novelSwipeNavigation: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_swipe_navigation", false).mirroredTo(
        preferenceStore.getBoolean("epigraph_book_swipe_chapter_navigation", false),
    ) { it }

    // Chapter title display format: 0 = name only, 1 = number only, 2 = both (name + number)
    val novelChapterTitleDisplay: Preference<Int> = preferenceStore.getInt("pref_novel_chapter_title_display", 2)


    // Show raw HTML (display HTML tags without parsing) - useful for debugging
    val novelShowRawHtml: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_show_raw_html", false)

    // TTS (Text-to-Speech) preferences
    val novelTtsSpeed: Preference<Float> = preferenceStore.getFloat("pref_novel_tts_speed", 1.0f).mirroredTo(
        preferenceStore.getFloat("aethon_book_tts_rate", 1.0f),
    ) { it }
    val novelTtsPitch: Preference<Float> = preferenceStore.getFloat("pref_novel_tts_pitch", 1.0f).mirroredTo(
        preferenceStore.getFloat("aethon_book_tts_pitch", 1.0f),
    ) { it }
    val novelTtsVoice: Preference<String> = preferenceStore.getString("pref_novel_tts_voice", "").mirroredTo(
        preferenceStore.getString("aethon_book_tts_voice", ""),
    ) { it }
    // Empty string ⇒ system default engine. Otherwise the engine package name (e.g.
    // "com.google.android.tts"); fed into `TextToSpeech(context, listener, engineName)`.
    val novelTtsEngine: Preference<String> = preferenceStore.getString("pref_novel_tts_engine", "")
    val novelTtsAutoNextChapter: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_tts_auto_next", true)
    val novelTtsHighlightStyle: Preference<String> = preferenceStore.getString("pref_novel_tts_highlight_style", "background") // background, underline, outline
    val novelTtsHighlightColor: Preference<Int> = preferenceStore.getInt("pref_novel_tts_highlight_color", 0xFFFFD54F.toInt())
    val novelTtsHighlightTextColor: Preference<Int> = preferenceStore.getInt("pref_novel_tts_highlight_text_color", 0xFF1A1A1A.toInt())
    val novelTtsEnableHighlight: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_tts_enable_highlight", true)
    val novelTtsKeepHighlightInView: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_tts_keep_highlight_in_view", true)
    val novelTtsBackgroundPlayback: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_tts_background_playback", false)
    val novelTtsLastReadParagraph: Preference<String> = preferenceStore.getString("pref_novel_tts_last_read_para", "{}") // JSON map of chapterId -> paragraphIndex

    // Tap a paragraph to start TTS from there. On by default per user request; can be
    // disabled if the user finds it noisy with the existing tap-to-scroll / nav zones.
    val novelTtsTapToStart: Preference<Boolean> = preferenceStore.getBoolean("pref_novel_tts_tap_to_start", true)

    // App-level default screen orientation when reading novels. Stored as a packed
    // OrientationType.flagValue (matches the manga `defaultOrientationType` storage shape) so the
    // same `OrientationType.fromPreference()` decoder works for both. Per-novel overrides live on
    // `Manga.orientationType` and take precedence; this is the fallback used when the per-novel
    // value is `OrientationType.DEFAULT.flagValue`. Shown under Reader › Novel › Display.
    val novelDefaultOrientationType: Preference<Int> = preferenceStore.getInt(
        "pref_novel_default_orientation_type_key",
        OrientationType.FREE.flagValue,
    ).mirroredTo(preferenceStore.getInt("aethon_book_reader_orientation", android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED)) { flagValue ->
        OrientationType.entries.firstOrNull { it.flagValue == flagValue }?.flag
            ?: android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }

    /**
     * Restores novel reader controls and appearance without touching reading progress or TTS
     * resume state.  Keeping this list explicit makes the reset safe when new app preferences
     * are added to the same PreferenceStore.
     */
    fun resetNovelReaderSettingsToDefaults() {
        resetEdgeBrightnessSettingsToDefaults()
        novelFontSize.set(16)
        novelFontFamily.set("sans-serif")
        novelTheme.set("app")
        novelLineHeight.set(1.6f)
        novelTextAlign.set("left")
        novelAutoScrollSpeed.set(15)
        novelVolumeKeysScroll.set(false)
        novelTapToScroll.set(false)
        novelDoubleTapAction.set(epigraph.novel.reader.NovelTapAction.TOGGLE_MENU.ordinal)
        novelLongTapAction.set(epigraph.novel.reader.NovelTapAction.NONE.ordinal)
        novelTextSelectable.set(true)
        novelBlockMedia.set(false)
        novelFontColor.set(0)
        novelBackgroundColor.set(0)
        novelParagraphIndent.set(0f)
        novelMarginLeft.set(16)
        novelMarginRight.set(16)
        novelMarginTop.set(50)
        novelMarginBottom.set(16)
        novelMarginsCropped.set(false)
        enableEpubStyles.set(true)
        enableEpubJs.set(false)
        novelSourceCssPriority.set(false)
        novelInfiniteScroll.set(false)
        novelKeepChaptersLoaded.set(0)
        novelCustomBrightness.set(false)
        novelCustomBrightnessValue.set(0)
        novelColorFilter.set(false)
        novelColorFilterValue.set(0)
        novelColorFilterMode.set(0)
        novelGrayscale.set(false)
        novelInvertedColors.set(false)
        novelAutoLoadNextChapterAt.set(95)
        novelMarkAsReadThreshold.set(95)
        novelMarkShortChapterAsRead.set(true)
        novelCustomCss.set("")
        novelCustomJs.set("")
        novelCustomCssSnippets.set("[]")
        novelCustomJsSnippets.set("[]")
        novelRegexReplacements.set(DEFAULT_NOVEL_REGEX_RULES)
        novelStylePresets.set("[]")
        novelTextNormalize.set(true)
        novelTextAggressiveCleanup.set(false)
        novelShowProgressSlider.set(true)
        novelProgressSliderPosition.set("bottom-center")
        novelVerticalScrollbar.set(false)
        novelVerticalScrollbarPosition.set("right")
        novelVerticalProgressSliderSize.set("half")
        novelHideChapterTitle.set(false)
        novelForceTextLowercase.set(false)
        novelAutoSplitText.set(false)
        novelAutoSplitWordCount.set(50)
        novelUseOriginalFonts.set(false)
        novelKeepScreenOn.set(false)
        novelFullscreen.set(true)
        novelParagraphSpacing.set(0.5f)
        novelSwipeNavigation.set(false)
        novelChapterTitleDisplay.set(2)
        novelShowRawHtml.set(false)
        novelTtsSpeed.set(1.0f)
        novelTtsPitch.set(1.0f)
        novelTtsVoice.set("")
        novelTtsEngine.set("")
        novelTtsAutoNextChapter.set(true)
        novelTtsHighlightStyle.set("background")
        novelTtsHighlightColor.set(0xFFFFD54F.toInt())
        novelTtsHighlightTextColor.set(0xFF1A1A1A.toInt())
        novelTtsEnableHighlight.set(true)
        novelTtsKeepHighlightInView.set(true)
        novelTtsBackgroundPlayback.set(false)
        novelTtsTapToStart.set(true)
        novelDefaultOrientationType.set(OrientationType.FREE.flagValue)
    }
    // endregion
}
