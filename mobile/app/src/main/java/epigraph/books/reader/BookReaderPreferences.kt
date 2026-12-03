package epigraph.books.reader

import eu.kanade.tachiyomi.core.preference.Preference
import eu.kanade.tachiyomi.core.preference.PreferenceStore
import eu.kanade.tachiyomi.ui.reader.settings.OrientationType
import kotlin.math.roundToInt

class BookReaderPreferences(private val store: PreferenceStore) {
    val fullscreen = store.getBoolean("aethon_book_reader_fullscreen", true).mirroredTo(store.getBoolean("pref_novel_fullscreen", true)) { it }
    val keepScreenOn = store.getBoolean("aethon_book_reader_keep_screen_on", false).mirroredTo(
        store.getBoolean("pref_novel_keep_screen_on", false),
    ) { it }
    val showPageNumber = store.getBoolean("aethon_book_reader_show_page_number", true)
    val orientation = store.getInt("aethon_book_reader_orientation", android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED).mirroredTo(
        store.getInt("pref_novel_default_orientation_type_key", OrientationType.FREE.flagValue),
    ) { flag ->
        if (flag == android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED) {
            OrientationType.FREE.flagValue
        } else {
            OrientationType.entries.firstOrNull { it.flag == flag }?.flagValue ?: OrientationType.FREE.flagValue
        }
    }
    val volumeKeys = store.getBoolean("aethon_book_reader_volume_keys", false).mirroredTo(
        store.getBoolean("pref_novel_volume_keys_scroll", false),
    ) { it }
    val volumeKeysInverted = store.getBoolean("aethon_book_reader_volume_keys_inverted", false)

    val epubFontScale = store.getFloat("aethon_epub_font_scale", 1.0f).mirroredTo(
        store.getInt("pref_novel_font_size", 16),
    ) { (it * 16f).roundToInt().coerceIn(10, 40) }
    val epubLineHeight = store.getFloat("aethon_epub_line_height", 1.6f).mirroredTo(
        store.getFloat("pref_novel_line_height", 1.6f),
    ) { it }
    val epubFontFamily = store.getString("aethon_epub_font_family", "sans-serif").mirroredTo(
        store.getString("pref_novel_font_family", "sans-serif"),
    ) { family -> when (family.lowercase()) {
        "serif", "georgia, serif", "times new roman, serif" -> "serif"
        "monospace" -> "monospace"
        else -> "sans-serif"
    } }
    val epubTextAlign = store.getString("aethon_epub_text_align", "left").mirroredTo(
        store.getString("pref_novel_text_align", "left"),
    ) { if (it == "justified") "justify" else it }
    val epubParagraphSpacing = store.getFloat("aethon_epub_paragraph_spacing", 0.5f).mirroredTo(
        store.getFloat("pref_novel_paragraph_spacing", 0.5f),
    ) { it }
    val epubTheme = store.getString("aethon_epub_theme", "system").mirroredTo(
        store.getString("pref_novel_theme", "app"),
    ) { theme -> when (theme) { "system" -> "app"; "oled" -> "black"; else -> theme } }
    val epubFlow = store.getString("aethon_epub_flow", "scroll")
    val epubAnimateTransitions = store.getBoolean("aethon_epub_animate_transitions", true)
    val epubContentWidth = store.getInt("aethon_epub_content_width", 0)
    /** The HUD "Crop borders" toggle: drops the text margins without touching the saved width. */
    val marginsCropped = store.getBoolean("epigraph_book_margins_cropped", false).mirroredTo(
        store.getBoolean("pref_novel_margins_cropped", false),
    ) { it }
    /** Scroll flow: a horizontal swipe changes chapter, as "Swipe to change chapters" does for novels. */
    val swipeChapterNavigation = store.getBoolean("epigraph_book_swipe_chapter_navigation", false).mirroredTo(
        store.getBoolean("pref_novel_swipe_navigation", false),
    ) { it }
    /** [epigraph.novel.reader.NovelTapAction] ordinals, with the novel reader's defaults. */
    val doubleTapAction = store.getInt(
        "epigraph_book_double_tap_action",
        epigraph.novel.reader.NovelTapAction.TOGGLE_MENU.ordinal,
    ).mirroredTo(store.getInt("pref_novel_double_tap_action", epigraph.novel.reader.NovelTapAction.TOGGLE_MENU.ordinal)) { it }
    val longTapAction = store.getInt(
        "epigraph_book_long_tap_action",
        epigraph.novel.reader.NovelTapAction.NONE.ordinal,
    ).mirroredTo(store.getInt("pref_novel_long_tap_action", epigraph.novel.reader.NovelTapAction.NONE.ordinal)) { it }

    val pdfFitMode = store.getString("aethon_pdf_fit_mode", "both")
    val pdfHorizontal = store.getBoolean("aethon_pdf_horizontal", false)
    val pdfTwoPage = store.getBoolean("aethon_pdf_two_page", false)
    val pdfReflow = store.getBoolean("aethon_pdf_reflow", false)

    val ttsRate = store.getFloat("aethon_book_tts_rate", 1.0f).mirroredTo(
        store.getFloat("pref_novel_tts_speed", 1.0f),
    ) { it }
    val ttsPitch = store.getFloat("aethon_book_tts_pitch", 1.0f).mirroredTo(
        store.getFloat("pref_novel_tts_pitch", 1.0f),
    ) { it }
    val ttsVoice = store.getString("aethon_book_tts_voice", "").mirroredTo(
        store.getString("pref_novel_tts_voice", ""),
    ) { it }

    val colorFilterEnabled = store.getBoolean("aethon_book_filter_enabled", false).mirroredTo(store.getBoolean("pref_novel_color_filter", false)) { it }
    val colorFilterValue = store.getInt("aethon_book_filter_value", 0).mirroredTo(store.getInt("pref_novel_color_filter_value", 0)) { it }
    val colorFilterMode = store.getInt("aethon_book_filter_mode", 0).mirroredTo(store.getInt("pref_novel_color_filter_mode", 0)) { it }
    val customBrightness = store.getBoolean("aethon_book_brightness_enabled", false).mirroredTo(store.getBoolean("pref_novel_custom_brightness", false)) { it }
    val customBrightnessValue = store.getInt("aethon_book_brightness_value", 0).mirroredTo(store.getInt("pref_novel_custom_brightness_value", 0)) { it }
    val grayscale = store.getBoolean("aethon_book_filter_grayscale", false).mirroredTo(store.getBoolean("pref_novel_grayscale", false)) { it }
    val invertedColors = store.getBoolean("aethon_book_filter_inverted", false).mirroredTo(store.getBoolean("pref_novel_inverted_colors", false)) { it }

    val legacyMigrationComplete = store.getBoolean("aethon_book_reader_legacy_migration_complete", false)

    /** Restores reader defaults while preserving imported files, locators and bookmarks. */
    fun resetReaderSettingsToDefaults() {
        fullscreen.set(true)
        keepScreenOn.set(false)
        showPageNumber.set(true)
        orientation.set(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED)
        volumeKeys.set(false)
        volumeKeysInverted.set(false)

        epubFontScale.set(1.0f)
        epubLineHeight.set(1.6f)
        epubFontFamily.set("sans-serif")
        epubTextAlign.set("left")
        epubParagraphSpacing.set(0.5f)
        epubTheme.set("system")
        epubFlow.set("scroll")
        epubAnimateTransitions.set(true)
        epubContentWidth.set(0)
        marginsCropped.set(false)
        swipeChapterNavigation.set(false)
        doubleTapAction.set(epigraph.novel.reader.NovelTapAction.TOGGLE_MENU.ordinal)
        longTapAction.set(epigraph.novel.reader.NovelTapAction.NONE.ordinal)

        pdfFitMode.set("both")
        pdfHorizontal.set(false)
        pdfTwoPage.set(false)
        pdfReflow.set(false)

        ttsRate.set(1.0f)
        ttsPitch.set(1.0f)
        ttsVoice.set("")
        colorFilterEnabled.set(false)
        colorFilterValue.set(0)
        colorFilterMode.set(0)
        customBrightness.set(false)
        customBrightnessValue.set(0)
        grayscale.set(false)
        invertedColors.set(false)
    }

    fun migrateLegacy(read: LegacyBookReaderPreferences) {
        if (legacyMigrationComplete.get()) return
        copyFloat(read, "epub_font_scale", epubFontScale)
        copyFloat(read, "epub_line_height", epubLineHeight)
        copyString(read, "epub_font_family", epubFontFamily)
        copyString(read, "epub_text_align", epubTextAlign)
        copyFloat(read, "epub_paragraph_spacing", epubParagraphSpacing)
        copyString(read, "epub_theme", epubTheme)
        copyString(read, "epub_flow", epubFlow)
        copyInt(read, "epub_content_width", epubContentWidth)
        copyString(read, "pdf_fit_mode", pdfFitMode)
        copyBoolean(read, "pdf_horizontal", pdfHorizontal)
        copyBoolean(read, "pdf_two_page", pdfTwoPage)
        copyBoolean(read, "pdf_reflow", pdfReflow)
        copyFloat(read, "tts_rate", ttsRate)
        copyFloat(read, "tts_pitch", ttsPitch)
        read.string("tts_voice")?.let(ttsVoice::set)
        if (!invertedColors.get()) read.boolean("pdf_night_mode")?.let(invertedColors::set)
        legacyMigrationComplete.set(true)
    }

    private fun copyFloat(read: LegacyBookReaderPreferences, key: String, target: Preference<Float>) {
        read.float(key)?.let(target::set)
    }

    private fun copyInt(read: LegacyBookReaderPreferences, key: String, target: Preference<Int>) {
        read.int(key)?.let(target::set)
    }

    private fun copyString(read: LegacyBookReaderPreferences, key: String, target: Preference<String>) {
        read.string(key)?.let(target::set)
    }

    private fun copyBoolean(read: LegacyBookReaderPreferences, key: String, target: Preference<Boolean>) {
        read.boolean(key)?.let(target::set)
    }
}

/**
 * The margin on each side that leaves the text column the "Content width" percentage of
 * [viewportWidth], in the same unit.
 *
 * `0` (the default) keeps the reader's own margins. Values above 100 come from an older pixel-based
 * setting and are treated as automatic as well, instead of being read as a percentage.
 */
fun contentWidthSideMargin(contentWidthPercent: Int, viewportWidth: Int): Double? {
    if (contentWidthPercent !in 1..100) return null
    return viewportWidth * (100 - contentWidthPercent) / 200.0
}

/**
 * Readium page-margin factor for the "Content width" setting. Readium multiplies it by the page
 * gutter of its stylesheet. That stylesheet also caps the body at 40rem, so on a tablet the
 * percentage is reached only until the cap.
 */
fun epubPageMarginsForContentWidth(contentWidthPercent: Int, viewportWidthDp: Int): Double? =
    contentWidthSideMargin(contentWidthPercent, viewportWidthDp)?.let { it / readiumPageGutter(viewportWidthDp) }

/** `--RS__pageGutter` in ReadiumCSS-after.css, by its media queries. */
private fun readiumPageGutter(viewportWidthDp: Int): Int = when {
    viewportWidthDp >= 1200 -> 50
    viewportWidthDp >= 720 -> 40
    viewportWidthDp >= 560 -> 30
    else -> 20
}

interface LegacyBookReaderPreferences {
    fun float(key: String): Float?
    fun int(key: String): Int?
    fun string(key: String): String?
    fun boolean(key: String): Boolean?
}

/**
 * The orientations the novel reader offers. Books store the [OrientationType.flag] itself, so the
 * per-series DEFAULT is left out and FREE stands for the unspecified flag.
 */
val BOOK_ORIENTATION_TYPES: List<OrientationType> = OrientationType.entries - OrientationType.DEFAULT

fun bookOrientationType(flag: Int): OrientationType =
    BOOK_ORIENTATION_TYPES.firstOrNull { it.flag == flag } ?: OrientationType.FREE
