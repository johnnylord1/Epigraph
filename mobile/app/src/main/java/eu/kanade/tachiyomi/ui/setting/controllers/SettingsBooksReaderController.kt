package eu.kanade.tachiyomi.ui.setting.controllers

import epigraph.books.reader.BookReaderPreferences
import epigraph.reader.tts.TtsVoiceCatalog
import androidx.preference.PreferenceScreen
import eu.kanade.tachiyomi.R
import eu.kanade.tachiyomi.data.preference.PreferenceKeys as Keys
import eu.kanade.tachiyomi.ui.setting.SettingsLegacyController
import eu.kanade.tachiyomi.ui.setting.bindTo
import eu.kanade.tachiyomi.ui.setting.defaultValue
import eu.kanade.tachiyomi.ui.setting.onClick
import eu.kanade.tachiyomi.ui.setting.preference
import eu.kanade.tachiyomi.ui.setting.listPreference
import eu.kanade.tachiyomi.ui.setting.intListPreference
import eu.kanade.tachiyomi.ui.setting.multiSelectListPreferenceMat
import eu.kanade.tachiyomi.ui.setting.onChange
import eu.kanade.tachiyomi.ui.setting.preferenceCategory
import eu.kanade.tachiyomi.ui.setting.seekBarPreference
import eu.kanade.tachiyomi.ui.setting.switchPreference
import eu.kanade.tachiyomi.ui.setting.titleMRes as titleRes
import yokai.domain.ui.settings.ReaderPreferences
import yokai.i18n.MR
import yokai.util.koin.get
import yokai.util.lang.getString

class SettingsBooksReaderController : SettingsLegacyController() {
    override fun setupPreferenceScreen(screen: PreferenceScreen) = screen.apply {
        title = context.getString(R.string.epigraph_books)
        populateBooksReaderPreferences(this)
    }
}

fun SettingsLegacyController.populateBooksReaderPreferences(screen: PreferenceScreen) {
    val bookPreferences: BookReaderPreferences = get()
    val readerPreferences: ReaderPreferences = get()
    screen.apply {
        preferenceCategory {
            titleRes = MR.strings.display
            intListPreference(activity) {
                isPersistent = false
                titleRes = MR.strings.default_orientation
                entries = listOf(
                    context.getString(MR.strings.automatic),
                    context.getString(MR.strings.portrait),
                    context.getString(MR.strings.landscape),
                )
                entryValues = listOf(
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED,
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT,
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE,
                )
                val normalizedOrientation = when (bookPreferences.orientation.get()) {
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT,
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT,
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT ->
                        android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE,
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE,
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE ->
                        android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
                    else -> android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                }
                defaultValue = normalizedOrientation
                customSelectedValue = normalizedOrientation
                onChange { value ->
                    val chosen = value as Int
                    customSelectedValue = chosen
                    bookPreferences.orientation.set(chosen)
                    true
                }
            }
            switchPreference {
                bindTo(bookPreferences.fullscreen)
                titleRes = MR.strings.fullscreen
            }
            switchPreference {
                bindTo(bookPreferences.keepScreenOn)
                titleRes = MR.strings.keep_screen_on
            }
            switchPreference {
                bindTo(bookPreferences.showPageNumber)
                titleRes = MR.strings.show_page_number
            }
            edgeBrightnessControls(readerPreferences, activity) {
                epigraph.reader.EdgeBrightnessPreviewInteraction.progressDockedOnSelectedEdge(
                    preferences.bookVerticalSeekbarFormats().get().isNotEmpty(),
                    preferences.readerVerticalSeekbarDockLeft().get(),
                    readerPreferences.edgeBrightnessSide.get(),
                )
            }
            val bookCustomBrightnessValue = bookPreferences.customBrightnessValue
            switchPreference {
                bindTo(bookPreferences.customBrightness)
                title = context.getString(MR.strings.use_custom_brightness)
                defaultValue = bookPreferences.customBrightness.get()
                isChecked = bookPreferences.customBrightness.get()
                onChange { value ->
                    val checked = value as Boolean
                    screen.findPreference<androidx.preference.Preference>(bookCustomBrightnessValue.key())?.isVisible = checked
                    bookPreferences.customBrightness.set(checked)
                    true
                }
            }
            seekBarPreference {
                bindTo(bookCustomBrightnessValue)
                title = context.getString(R.string.epigraph_reader_brightness)
                min = -75
                max = 100
                showSeekBarValue = true
                defaultValue = bookCustomBrightnessValue.get()
                isVisible = bookPreferences.customBrightness.get()
            }
        }

        preferenceCategory {
            title = context.getString(R.string.epigraph_epub)
            floatSeekBar(bookPreferences.epubFontScale, context.getString(MR.strings.novel_font_size), 50, 250, 100f)
            floatSeekBar(bookPreferences.epubLineHeight, context.getString(MR.strings.novel_line_height), 110, 300, 100f)
            floatSeekBar(bookPreferences.epubParagraphSpacing, context.getString(R.string.epigraph_reader_paragraph_spacing), 0, 300, 100f)
            seekBarPreference {
                bindTo(bookPreferences.epubContentWidth)
                title = context.getString(R.string.epigraph_reader_content_width)
                min = 0
                max = 100
                seekBarIncrement = 5
                showSeekBarValue = true
            }
            listPreference(activity) {
                bindTo(bookPreferences.epubFontFamily)
                titleRes = MR.strings.novel_font_family
                entries = listOf(
                    context.getString(MR.strings.book_reader_font_serif),
                    context.getString(MR.strings.book_reader_font_sans),
                    context.getString(MR.strings.book_reader_font_mono),
                )
                entryValues = listOf("serif", "sans-serif", "monospace")
            }
            listPreference(activity) {
                bindTo(bookPreferences.epubTextAlign)
                titleRes = MR.strings.novel_text_align
                entries = listOf(
                    context.getString(MR.strings.left),
                    context.getString(MR.strings.book_reader_align_justified),
                    context.getString(MR.strings.center),
                    context.getString(MR.strings.right),
                )
                entryValues = listOf("left", "justified", "center", "right")
            }
            listPreference(activity) {
                bindTo(bookPreferences.epubTheme)
                titleRes = MR.strings.novel_reader_theme
                entries = listOf(
                    context.getString(MR.strings.book_reader_theme_system),
                    context.getString(MR.strings.book_reader_theme_light),
                    context.getString(MR.strings.dark),
                    context.getString(MR.strings.book_reader_theme_sepia),
                    context.getString(MR.strings.book_reader_theme_oled),
                    context.getString(MR.strings.gray_background),
                )
                entryValues = listOf("system", "light", "dark", "sepia", "oled", "grey")
            }
        }

        preferenceCategory {
            title = context.getString(R.string.epigraph_pdf)
            listPreference(activity) {
                bindTo(bookPreferences.pdfFitMode)
                title = context.getString(R.string.epigraph_reader_fit_mode)
                entries = listOf(
                    context.getString(MR.strings.book_reader_fit_width),
                    context.getString(MR.strings.book_reader_fit_height),
                    context.getString(MR.strings.book_reader_fit_both),
                    context.getString(MR.strings.book_reader_fit_actual),
                )
                entryValues = listOf("width", "height", "both", "actual")
            }
            switchPreference {
                bindTo(bookPreferences.pdfReflow)
                title = context.getString(R.string.epigraph_reader_reflow)
            }
            switchPreference {
                bindTo(bookPreferences.pdfHorizontal)
                title = context.getString(R.string.epigraph_reader_horizontal_paging)
            }
            switchPreference {
                bindTo(bookPreferences.pdfTwoPage)
                title = context.getString(R.string.epigraph_reader_two_page)
            }
        }

        preferenceCategory {
            titleRes = MR.strings.navigation
            switchPreference {
                bindTo(bookPreferences.volumeKeys)
                titleRes = MR.strings.volume_keys
            }
            switchPreference {
                bindTo(bookPreferences.volumeKeysInverted)
                titleRes = MR.strings.invert_volume_keys
            }
            listPreference(activity) {
                bindTo(bookPreferences.epubFlow)
                title = context.getString(R.string.epigraph_reader_flow)
                entries = listOf(
                    context.getString(MR.strings.book_reader_flow_scroll),
                    context.getString(MR.strings.book_reader_flow_paginated),
                )
                entryValues = listOf("scroll", "paginated")
            }
            switchPreference {
                bindTo(bookPreferences.epubAnimateTransitions)
                titleRes = MR.strings.animate_page_transitions
            }
            switchPreference {
                key = Keys.alwaysShowChapterTransition
                titleRes = MR.strings.always_show_chapter_transition
                defaultValue = true
            }
            multiSelectListPreferenceMat(activity) {
                key = Keys.bookVerticalSeekbarFormats
                title = context.getString(R.string.reader_vertical_progress_modes)
                entries = listOf("EPUB", "PDF")
                entryValues = listOf("epub", "pdf")
                defaultValue = listOf("epub", "pdf")
                allSelectionRes = MR.strings.display_options
            }
            seekBarPreference {
                key = Keys.readerVerticalSeekbarHeightPercent
                title = context.getString(R.string.reader_vertical_progress_height)
                min = 60
                max = 100
                seekBarIncrement = 5
                showSeekBarValue = true
                setDefaultValue(65)
            }
            switchPreference {
                key = Keys.readerVerticalSeekbarDockLeft
                title = context.getString(R.string.reader_vertical_progress_place_left)
                defaultValue = false
            }
        }

        preferenceCategory {
            title = context.getString(MR.strings.custom_filter)
            switchPreference {
                bindTo(bookPreferences.colorFilterEnabled)
                title = context.getString(MR.strings.use_custom_color_filter)
            }
            bookColorChannel(bookPreferences.colorFilterValue, "A", 24)
            bookColorChannel(bookPreferences.colorFilterValue, "R", 16)
            bookColorChannel(bookPreferences.colorFilterValue, "G", 8)
            bookColorChannel(bookPreferences.colorFilterValue, "B", 0)
            intListPreference(activity) {
                isPersistent = false
                title = context.getString(MR.strings.color_filter_blend_mode)
                entries = context.resources.getStringArray(R.array.color_filter_modes).toList()
                entryRange = context.resources.getStringArray(R.array.color_filter_modes).indices
                defaultValue = bookPreferences.colorFilterMode.get()
                onChange { value -> bookPreferences.colorFilterMode.set(value as Int); true }
            }
            switchPreference {
                bindTo(bookPreferences.grayscale)
                title = context.getString(MR.strings.grayscale)
            }
            switchPreference {
                bindTo(bookPreferences.invertedColors)
                title = context.getString(MR.strings.pref_inverted_colors)
            }
        }

        preferenceCategory {
            titleRes = MR.strings.text_to_speech
            floatSeekBar(bookPreferences.ttsRate, context.getString(MR.strings.novel_tts_speed), 5, 30, 10f)
            floatSeekBar(bookPreferences.ttsPitch, context.getString(MR.strings.novel_tts_pitch), 5, 20, 10f)
            listPreference(activity) {
                bindTo(bookPreferences.ttsVoice)
                title = context.getString(R.string.epigraph_reader_tts_voice)
                // The voice also picks the spoken language. Installed voices load asynchronously.
                val systemDefault = context.getString(R.string.epigraph_reader_system_default)
                val saved = listOfNotNull(bookPreferences.ttsVoice.get().takeIf { it.isNotBlank() })
                entries = listOf(systemDefault) + saved
                entryValues = listOf("") + saved
                // Settings search builds this screen without an activity; don't start an engine then.
                var probe: android.speech.tts.TextToSpeech? = null
                if (activity != null) probe = TtsVoiceCatalog.probe(context) { voices ->
                    probe?.shutdown()
                    val selected = bookPreferences.ttsVoice.get()
                    val missing = listOfNotNull(selected.takeIf { it.isNotBlank() && voices.none { v -> v.name == it } })
                    entries = listOf(systemDefault) + missing + voices.map { it.label }
                    entryValues = listOf("") + missing + voices.map { it.name }
                    // Re-render the summary with the voice's label.
                    summaryProvider = summaryProvider
                }
            }
            preference {
                key = "pref_books_tts_open_settings"
                isPersistent = false
                title = context.getString(MR.strings.novel_tts_open_settings)
                onClick { TtsVoiceCatalog.openTtsSettings(context) }
            }
        }
    }
}

private fun androidx.preference.PreferenceCategory.floatSeekBar(
    preference: eu.kanade.tachiyomi.core.preference.Preference<Float>,
    label: String,
    minValue: Int,
    maxValue: Int,
    scale: Float,
) {
    seekBarPreference {
        isPersistent = false
        title = label
        min = minValue
        max = maxValue
        showSeekBarValue = false
        val initial = (preference.get() * scale).toInt().coerceIn(minValue, maxValue)
        defaultValue = initial
        summary = "%.2f".format(initial / scale)
        onChange { value ->
            val normalized = (value as Int).coerceIn(minValue, maxValue) / scale
            preference.set(normalized)
            summary = "%.2f".format(normalized)
            true
        }
    }
}

private fun androidx.preference.PreferenceCategory.bookColorChannel(
    preference: eu.kanade.tachiyomi.core.preference.Preference<Int>,
    label: String,
    shift: Int,
) {
    seekBarPreference {
        isPersistent = false
        title = label
        min = 0
        max = 255
        showSeekBarValue = true
        defaultValue = preference.get() shr shift and 0xFF
        onChange { value ->
            val mask = (0xFF shl shift).inv()
            preference.set((preference.get() and mask) or ((value as Int).coerceIn(0, 255) shl shift))
            true
        }
    }
}
