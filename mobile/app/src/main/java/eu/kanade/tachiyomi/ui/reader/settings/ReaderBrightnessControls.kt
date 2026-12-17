package eu.kanade.tachiyomi.ui.reader.settings

import android.view.View
import android.widget.CompoundButton
import androidx.core.view.isVisible

/** Binds the custom-brightness switch to the visibility of its dependent slider row. */
internal fun CompoundButton.bindBrightnessSlider(
    slider: View,
    enabled: Boolean,
    onChanged: (Boolean) -> Unit,
) {
    setOnCheckedChangeListener(null)
    isChecked = enabled
    slider.isVisible = enabled
    setOnCheckedChangeListener { _, checked ->
        slider.isVisible = checked
        onChanged(checked)
    }
}
