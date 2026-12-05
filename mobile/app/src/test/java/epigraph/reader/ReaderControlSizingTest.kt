package epigraph.reader

import android.app.Application
import android.view.ContextThemeWrapper
import android.view.LayoutInflater
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.slider.Slider
import eu.kanade.tachiyomi.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.ConscryptMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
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
