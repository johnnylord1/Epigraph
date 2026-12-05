package epigraph.reader

import android.content.Context
import android.util.AttributeSet
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import com.google.android.material.R as MaterialR
import com.google.android.material.button.MaterialButton
import com.google.android.material.button.MaterialButtonToggleGroup
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.slider.Slider
import dev.icerock.moko.resources.StringResource
import kotlin.math.roundToInt
import yokai.domain.ui.settings.ReaderPreferences
import yokai.i18n.MR
import yokai.util.lang.getString

/** In-reader shared controls used by the manga, novel, EPUB and PDF filter sheets. */
class EdgeBrightnessSettingsView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : LinearLayout(context, attrs) {
    var onConfigChanged: (() -> Unit)? = null
    var progressDockedOnSelectedEdge: () -> Boolean = { false }
    private var boundPreferences: ReaderPreferences? = null
    private var previewView: EdgeBrightnessPreviewView? = null
    init {
        orientation = VERTICAL
    }

    fun bind(preferences: ReaderPreferences, progressDockedOnSelectedEdge: () -> Boolean = this.progressDockedOnSelectedEdge) {
        boundPreferences = preferences
        this.progressDockedOnSelectedEdge = progressDockedOnSelectedEdge
        removeAllViews()
        val details = LinearLayout(context).apply { orientation = VERTICAL }
        val toggle = MaterialSwitch(context).apply {
            text = context.getString(MR.strings.edge_brightness_swipe)
            isChecked = preferences.edgeBrightnessSwipe.get()
            setOnCheckedChangeListener { _, checked ->
                preferences.edgeBrightnessSwipe.set(checked)
                details.visibility = if (checked) View.VISIBLE else View.GONE
                onConfigChanged?.invoke()
            }
        }
        addView(toggle, rowParams().apply { topMargin = 12.dp })
        addView(details, rowParams())
        previewView = EdgeBrightnessPreviewView(context).also { preview ->
            details.addView(preview, rowParams().apply { topMargin = 8.dp; bottomMargin = 8.dp })
        }
        details.addView(TextView(context).apply {
            text = context.getString(MR.strings.edge_brightness_swipe_summary)
            alpha = 0.72f
            setPadding(0, 0, 0, 8.dp)
        })
        details.addView(percentControl(MR.strings.edge_brightness_width, preferences.edgeBrightnessWidthPercent, 50, 250, 10))
        details.addView(percentControl(MR.strings.edge_brightness_height, preferences.edgeBrightnessHeightPercent, 30, 100, 2))
        details.addView(percentControl(MR.strings.edge_brightness_range, preferences.edgeBrightnessRangePercent, 25, 150, 5))
        details.addView(choiceControl(
            MR.strings.edge_brightness_position,
            listOf(MR.strings.edge_brightness_top, MR.strings.edge_brightness_center, MR.strings.edge_brightness_bottom),
            preferences.edgeBrightnessVerticalPosition,
        ))
        details.addView(choiceControl(
            MR.strings.edge_brightness_side,
            listOf(MR.strings.edge_brightness_left, MR.strings.edge_brightness_right),
            preferences.edgeBrightnessSide,
        ))
        details.visibility = if (toggle.isChecked) View.VISIBLE else View.GONE
        refreshPreview()
    }

    private fun percentControl(
        title: StringResource,
        preference: eu.kanade.tachiyomi.core.preference.Preference<Int>,
        minimum: Int,
        maximum: Int,
        step: Int,
    ): View {
        val container = LinearLayout(context).apply {
            orientation = VERTICAL
            setPadding(0, 4.dp, 0, 4.dp)
        }
        val heading = TextView(context)
        val clamped = preference.get().coerceIn(minimum, maximum)
        val snapped = (minimum + ((clamped - minimum).toFloat() / step).roundToInt() * step).coerceIn(minimum, maximum)
        val slider = Slider(context).apply {
            valueFrom = minimum.toFloat()
            valueTo = maximum.toFloat()
            stepSize = step.toFloat()
            value = snapped.toFloat()
        }
        val valueLabel = TextView(context).apply { gravity = android.view.Gravity.END }
        slider.isTickVisible = false
        slider.addOnChangeListener { _, value, fromUser ->
            if (fromUser) preference.set(value.toInt())
            this@EdgeBrightnessSettingsView.refreshPreview()
            valueLabel.text = "${value.toInt()}%"
        }
        val titleValue = LinearLayout(context).apply {
            orientation = HORIZONTAL
            addView(heading, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
            addView(valueLabel, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
        }
        heading.text = context.getString(title)
        valueLabel.text = "${snapped}%"
        container.addView(titleValue, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        container.addView(slider, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        return container
    }

    private fun choiceControl(
        title: StringResource,
        labels: List<StringResource>,
        preference: eu.kanade.tachiyomi.core.preference.Preference<Int>,
    ): View {
        val container = LinearLayout(context).apply {
            orientation = VERTICAL
            setPadding(0, 4.dp, 0, 8.dp)
        }
        container.addView(TextView(context).apply {
            text = context.getString(title)
            setPadding(0, 0, 0, 4.dp)
        })
        val group = MaterialButtonToggleGroup(context).apply {
            isSingleSelection = true
            isSelectionRequired = true
        }
        val selectedIndex = preference.get().coerceIn(labels.indices)
        val buttons = labels.mapIndexed { index, label ->
            MaterialButton(context, null, MaterialR.attr.materialButtonOutlinedStyle).apply {
                id = View.generateViewId()
                text = context.getString(label)
                isCheckable = true
                group.addView(this, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
                if (index == selectedIndex) group.check(id)
            }
        }
        group.addOnButtonCheckedListener { _, checkedId, checked ->
            if (checked) buttons.indexOfFirst { it.id == checkedId }.takeIf { it >= 0 }?.let {
                preference.set(it)
                refreshPreview()
            }
        }
        container.addView(group, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        return container
    }

    private fun rowParams() = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)

    private fun refreshPreview() {
        val prefs = boundPreferences ?: return
        previewView?.apply {
            progressDockedOnSelectedEdgeResolver = this@EdgeBrightnessSettingsView.progressDockedOnSelectedEdge
            refresh(EdgeBrightnessConfig(
                widthPercent = prefs.edgeBrightnessWidthPercent.get(),
                heightPercent = prefs.edgeBrightnessHeightPercent.get(),
                verticalPosition = prefs.edgeBrightnessVerticalPosition.get(),
                rangePercent = prefs.edgeBrightnessRangePercent.get(),
                side = prefs.edgeBrightnessSide.get(),
            ))
        }
        onConfigChanged?.invoke()
    }

    private val Int.dp: Int get() = (this * resources.displayMetrics.density).toInt()
}
