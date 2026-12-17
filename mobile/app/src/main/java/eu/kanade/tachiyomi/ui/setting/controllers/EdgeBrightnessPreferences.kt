package eu.kanade.tachiyomi.ui.setting.controllers

import androidx.preference.Preference
import androidx.preference.PreferenceCategory
import androidx.preference.PreferenceViewHolder
import dev.icerock.moko.resources.StringResource
import eu.kanade.tachiyomi.core.preference.Preference as CorePreference
import eu.kanade.tachiyomi.ui.setting.defaultValue
import eu.kanade.tachiyomi.ui.setting.intListPreference
import eu.kanade.tachiyomi.ui.setting.onChange
import eu.kanade.tachiyomi.ui.setting.seekBarPreference
import eu.kanade.tachiyomi.ui.setting.switchPreference
import kotlin.math.roundToInt
import yokai.domain.ui.settings.ReaderPreferences
import yokai.i18n.MR
import yokai.util.lang.getString

/** Shared settings rows for the manga, novel and book reader categories. */
internal fun PreferenceCategory.edgeBrightnessControls(
    readerPreferences: ReaderPreferences,
    activity: android.app.Activity?,
    progressDockedOnSelectedEdge: () -> Boolean,
) {
    val textContext = context
    val detailRows = mutableListOf<Preference>()
    val enabled = readerPreferences.edgeBrightnessSwipe.get()
    val previewRow = EdgeBrightnessPreviewPreference(textContext, readerPreferences, progressDockedOnSelectedEdge).apply {
        isVisible = enabled
        key = "${readerPreferences.edgeBrightnessSwipe.key()}_preview"
    }
    switchPreference {
        isPersistent = false
        key = readerPreferences.edgeBrightnessSwipe.key()
        title = textContext.getString(MR.strings.edge_brightness_swipe)
        summary = textContext.getString(MR.strings.edge_brightness_swipe_summary)
        defaultValue = enabled
        isChecked = enabled
        onChange { value ->
            val checked = value as Boolean
            readerPreferences.edgeBrightnessSwipe.set(checked)
            detailRows.forEach { it.isVisible = checked }
            previewRow.isVisible = checked
            true
        }
    }

    addPreference(previewRow)

    fun snap(raw: Int, range: IntRange, step: Int): Int {
        val clamped = raw.coerceIn(range)
        val steps = ((clamped - range.first).toFloat() / step).roundToInt()
        return (range.first + steps * step).coerceIn(range)
    }

    fun addPercentRow(titleRes: StringResource, preference: CorePreference<Int>, range: IntRange, step: Int) {
        seekBarPreference {
            isPersistent = false
            updatesContinuously = true
            key = preference.key()
            title = textContext.getString(titleRes)
            min = range.first
            max = range.last
            seekBarIncrement = step
            showSeekBarValue = true
            val display = snap(preference.get(), range, step)
            defaultValue = display
            value = display
            isVisible = enabled
            onChange { value ->
                val raw = value as Int
                val normalized = snap(raw, range, step)
                preference.set(normalized)
                previewRow.refreshPreview()
                if (normalized != raw) {
                    this.value = normalized
                    false
                } else {
                    true
                }
            }
        }.also(detailRows::add)
    }

    addPercentRow(MR.strings.edge_brightness_width, readerPreferences.edgeBrightnessWidthPercent, 50..250, 10)
    addPercentRow(MR.strings.edge_brightness_height, readerPreferences.edgeBrightnessHeightPercent, 30..100, 2)
    addPercentRow(MR.strings.edge_brightness_range, readerPreferences.edgeBrightnessRangePercent, 25..150, 5)

    fun addChoiceRow(titleRes: StringResource, preference: CorePreference<Int>, labels: List<StringResource>) {
        intListPreference(activity) {
            isPersistent = false
            key = preference.key()
            title = textContext.getString(titleRes)
            entries = labels.map { textContext.getString(it) }
            entryRange = labels.indices
            val initial = preference.get().coerceIn(labels.indices)
            defaultValue = initial
            customSelectedValue = initial
            isVisible = enabled
            onChange { value ->
                val selected = (value as Int).coerceIn(labels.indices)
                customSelectedValue = selected
                preference.set(selected)
                previewRow.refreshPreview()
                true
            }
        }.also(detailRows::add)
    }

    addChoiceRow(
        MR.strings.edge_brightness_position,
        readerPreferences.edgeBrightnessVerticalPosition,
        listOf(MR.strings.edge_brightness_top, MR.strings.edge_brightness_center, MR.strings.edge_brightness_bottom),
    )
    addChoiceRow(
        MR.strings.edge_brightness_side,
        readerPreferences.edgeBrightnessSide,
        listOf(MR.strings.edge_brightness_left, MR.strings.edge_brightness_right),
    )
}

private class EdgeBrightnessPreviewPreference(
    context: android.content.Context,
    private val preferences: ReaderPreferences,
    private val progressDockedOnSelectedEdge: () -> Boolean,
) : Preference(context) {
    private var boundPreview: epigraph.reader.EdgeBrightnessPreviewView? = null

    init {
        layoutResource = eu.kanade.tachiyomi.R.layout.edge_brightness_preview_preference
        isSelectable = false
    }

    fun refreshPreview() {
        val view = boundPreview
        if (view != null && view.isAttachedToWindow) {
            view.progressDockedOnSelectedEdgeResolver = progressDockedOnSelectedEdge
            view.refresh(preferences.edgeBrightnessConfig())
        } else {
            notifyChanged()
        }
    }

    override fun onBindViewHolder(holder: PreferenceViewHolder) {
        super.onBindViewHolder(holder)
        val preview = holder.findViewById(eu.kanade.tachiyomi.R.id.edge_brightness_preview) as? epigraph.reader.EdgeBrightnessPreviewView
        boundPreview = preview
        preview?.progressDockedOnSelectedEdgeResolver = progressDockedOnSelectedEdge
        preview?.refresh(preferences.edgeBrightnessConfig())
    }
}
