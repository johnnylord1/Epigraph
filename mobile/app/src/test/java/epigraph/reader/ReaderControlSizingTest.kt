package epigraph.reader

import android.app.Application
import android.view.ContextThemeWrapper
import android.view.LayoutInflater
import android.view.View
import androidx.core.view.isVisible
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.slider.Slider
import eu.kanade.tachiyomi.R
import eu.kanade.tachiyomi.ui.reader.settings.bindBrightnessSlider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.ConscryptMode
import org.xmlpull.v1.XmlPullParser

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
@ConscryptMode(ConscryptMode.Mode.OFF)
class ReaderControlSizingTest {
    private val context by lazy {
        ContextThemeWrapper(RuntimeEnvironment.getApplication(), R.style.Theme_Tachiyomi)
    }

    @Test
    fun `programmatic slider uses compact dimensions and keeps touch target`() {
        assertCompactSlider(Slider(context))
    }

    @Test
    fun `programmatic material switch uses compact drawables and keeps touch target`() {
        assertCompactSwitch(MaterialSwitch(context))
    }

    @Test
    fun `novel XML sliders inherit compact dimensions`() {
        listOf(R.layout.widget_novel_slider_float, R.layout.widget_novel_slider_int).forEach { layoutId ->
            val root = LayoutInflater.from(context).inflate(layoutId, null)
            assertCompactSlider(root.findViewById(R.id.slider))
        }
    }

    @Test
    fun `preference switch widget inherits compact dimensions`() {
        val materialSwitch = LayoutInflater.from(context)
            .inflate(R.layout.preference_widget_material_switch, null) as MaterialSwitch

        assertCompactSwitch(materialSwitch)
    }

    @Test
    fun `brightness and edge controls are in display layouts and absent from filters`() {
        val comicDisplay = layoutNodes(R.layout.reader_general_layout)
        val novelDisplay = layoutNodes(R.layout.reader_novel_appearance)
        val bookPage = layoutNodes(R.layout.reader_book_settings_page)
        val filter = layoutNodes(R.layout.reader_color_filter)

        assertEquals(1, comicDisplay.count { it.id == R.id.custom_brightness })
        assertEquals(1, comicDisplay.count { it.id == R.id.brightness_slider_compose })
        assertEquals(1, comicDisplay.count { it.id == R.id.edge_brightness_settings })

        assertEquals(1, novelDisplay.count { it.id == R.id.custom_brightness })
        assertEquals(1, novelDisplay.count { it.id == R.id.brightness_value })
        assertEquals(1, novelDisplay.count { it.id == R.id.edge_brightness_settings })
        assertEquals(1, novelDisplay.count { it.id == R.id.fullscreen })

        val generalGroup = bookPage.single { it.id == R.id.general_group }
        val filterGroup = bookPage.single { it.id == R.id.filter_group }
        assertEquals(1, bookPage.count { it.id == R.id.custom_brightness && generalGroup.id in it.ancestors })
        assertEquals(1, bookPage.count { it.id == R.id.brightness && generalGroup.id in it.ancestors })
        assertEquals(1, bookPage.count { it.id == R.id.edge_brightness_settings && generalGroup.id in it.ancestors })
        assertFalse(bookPage.any { it.id == R.id.custom_brightness && filterGroup.id in it.ancestors })
        assertFalse(bookPage.any { it.id == R.id.brightness && filterGroup.id in it.ancestors })
        assertFalse(bookPage.any { it.id == R.id.edge_brightness_settings && filterGroup.id in it.ancestors })
        assertTrue(bookPage.any { it.id == R.id.color_filter_enabled && filterGroup.id in it.ancestors })
        assertTrue(bookPage.any { it.id == R.id.grayscale && filterGroup.id in it.ancestors })
        assertTrue(bookPage.any { it.id == R.id.inverted && filterGroup.id in it.ancestors })

        assertTrue(filter.any { it.id == R.id.switch_color_filter })
        assertTrue(filter.any { it.id == R.id.grayscale })
        assertTrue(filter.any { it.id == R.id.inverted_colors })
        assertFalse(filter.any { it.id == R.id.custom_brightness })
        assertFalse(filter.any { it.id == R.id.brightness_slider_compose })
        assertFalse(filter.any { it.id == R.id.edge_brightness_settings })
    }

    @Test
    fun `custom brightness slider visibility follows its switch`() {
        val toggle = MaterialSwitch(context)
        val slider = View(context)
        var savedEnabled: Boolean? = null

        toggle.bindBrightnessSlider(slider, enabled = false) { savedEnabled = it }

        assertFalse(slider.isVisible)
        toggle.isChecked = true
        assertTrue(slider.isVisible)
        assertEquals(true, savedEnabled)
        toggle.isChecked = false
        assertFalse(slider.isVisible)
        assertEquals(false, savedEnabled)
    }

    private fun layoutNodes(layoutId: Int): List<LayoutNode> {
        val parser = context.resources.getLayout(layoutId)
        val ids = mutableListOf<Int>()
        val nodes = mutableListOf<LayoutNode>()
        try {
            while (parser.eventType != XmlPullParser.END_DOCUMENT) {
                when (parser.eventType) {
                    XmlPullParser.START_TAG -> {
                        val id = parser.getAttributeResourceValue(ANDROID_NS, "id", 0)
                        if (id != 0) nodes += LayoutNode(id, ids.toList())
                        ids += id
                    }
                    XmlPullParser.END_TAG -> if (ids.isNotEmpty()) ids.removeAt(ids.lastIndex)
                }
                parser.next()
            }
        } finally {
            parser.close()
        }
        return nodes
    }

    private data class LayoutNode(val id: Int, val ancestors: List<Int>)

    private companion object {
        const val ANDROID_NS = "http://schemas.android.com/apk/res/android"
    }

    private fun assertCompactSlider(slider: Slider) {
        val density = context.resources.displayMetrics.density
        assertEquals(4f, slider.trackHeight / density, 0f)
        assertEquals(16f, slider.thumbWidth / density, 0f)
        assertEquals(16f, slider.thumbHeight / density, 0f)
        assertEquals(0f, slider.thumbTrackGapSize / density, 0f)
        assertEquals(0f, slider.trackStopIndicatorSize / density, 0f)
        assertEquals(16f, slider.haloRadius / density, 0f)
        assertTrue(slider.minimumHeight >= (48 * density).toInt())
    }

    private fun assertCompactSwitch(materialSwitch: MaterialSwitch) {
        val density = context.resources.displayMetrics.density
        assertEquals(42f, materialSwitch.trackDrawable!!.intrinsicWidth / density, 0f)
        assertEquals(24f, materialSwitch.trackDrawable!!.intrinsicHeight / density, 0f)
        assertEquals(20f, materialSwitch.thumbDrawable!!.intrinsicWidth / density, 0f)
        assertTrue(materialSwitch.minimumHeight >= (48 * density).toInt())
    }
}
