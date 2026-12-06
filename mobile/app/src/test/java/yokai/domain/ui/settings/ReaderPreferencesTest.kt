package yokai.domain.ui.settings

import eu.kanade.tachiyomi.core.preference.InMemoryPreferenceStore
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ReaderPreferencesTest {
    @Test
    fun `edge brightness settings persist defaults and clamp invalid stored values`() {
        val store = InMemoryPreferenceStore()
        val preferences = ReaderPreferences(store)

        assertTrue(preferences.edgeBrightnessSwipe.get())
        assertEquals(100, preferences.edgeBrightnessWidthPercent.get())
        assertEquals(88, preferences.edgeBrightnessHeightPercent.get())
        assertEquals(1, preferences.edgeBrightnessVerticalPosition.get())
        assertEquals(80, preferences.edgeBrightnessRangePercent.get())
        assertEquals(0, preferences.edgeBrightnessSide.get())

        preferences.edgeBrightnessWidthPercent.set(180)
        assertEquals(180, ReaderPreferences(store).edgeBrightnessWidthPercent.get())
        store.getInt("pref_reader_brightness_edge_width_percent", 100).set(999)
        store.getInt("pref_reader_brightness_edge_height_percent", 88).set(1)
        store.getInt("pref_reader_brightness_edge_vertical_position", 1).set(8)
        store.getInt("pref_reader_brightness_edge_range_percent", 80).set(1)
        store.getInt("pref_reader_brightness_edge_side", 0).set(3)
        assertEquals(250, preferences.edgeBrightnessWidthPercent.get())
        assertEquals(30, preferences.edgeBrightnessHeightPercent.get())
        assertEquals(2, preferences.edgeBrightnessVerticalPosition.get())
        assertEquals(25, preferences.edgeBrightnessRangePercent.get())
        assertEquals(1, preferences.edgeBrightnessSide.get())
    }

    @Test
    fun `edge brightness reset restores all customization defaults`() {
        val preferences = ReaderPreferences(InMemoryPreferenceStore())
        preferences.edgeBrightnessSwipe.set(false)
        preferences.edgeBrightnessWidthPercent.set(180)
        preferences.edgeBrightnessHeightPercent.set(44)
        preferences.edgeBrightnessVerticalPosition.set(0)
        preferences.edgeBrightnessRangePercent.set(120)
        preferences.edgeBrightnessSide.set(1)

        preferences.resetEdgeBrightnessSettingsToDefaults()

        assertTrue(preferences.edgeBrightnessSwipe.get())
        assertEquals(100, preferences.edgeBrightnessWidthPercent.get())
        assertEquals(88, preferences.edgeBrightnessHeightPercent.get())
        assertEquals(1, preferences.edgeBrightnessVerticalPosition.get())
        assertEquals(80, preferences.edgeBrightnessRangePercent.get())
        assertEquals(0, preferences.edgeBrightnessSide.get())
    }

    @Test
    fun `novel display keys and aligned values remain persisted`() {
        val preferences = ReaderPreferences(InMemoryPreferenceStore())

        preferences.novelFullscreen.set(false)
        preferences.novelCustomBrightness.set(true)
        preferences.novelCustomBrightnessValue.set(-35)
        preferences.edgeBrightnessSwipe.set(false)
        preferences.edgeBrightnessSide.set(1)
        preferences.novelFontSize.set(40)
        preferences.novelFontFamily.set("Georgia, serif")
        preferences.novelTextAlign.set("right")
        preferences.novelTheme.set("custom")
        preferences.novelFontColor.set(0xFF123456.toInt())
        preferences.novelBackgroundColor.set(0xFF654321.toInt())
        preferences.novelAutoScrollSpeed.set(50)

        assertEquals("pref_novel_fullscreen", preferences.novelFullscreen.key())
        assertEquals("pref_novel_custom_brightness", preferences.novelCustomBrightness.key())
        assertEquals("pref_novel_custom_brightness_value", preferences.novelCustomBrightnessValue.key())
        assertEquals("pref_reader_brightness_edge_swipe", preferences.edgeBrightnessSwipe.key())
        assertEquals("pref_reader_brightness_edge_side", preferences.edgeBrightnessSide.key())
        assertFalse(preferences.novelFullscreen.get())
        assertTrue(preferences.novelCustomBrightness.get())
        assertEquals(-35, preferences.novelCustomBrightnessValue.get())
        assertFalse(preferences.edgeBrightnessSwipe.get())
        assertEquals(1, preferences.edgeBrightnessSide.get())
        assertEquals(40, preferences.novelFontSize.get())
        assertEquals("Georgia, serif", preferences.novelFontFamily.get())
        assertEquals("right", preferences.novelTextAlign.get())
        assertEquals("custom", preferences.novelTheme.get())
        assertEquals(0xFF123456.toInt(), preferences.novelFontColor.get())
        assertEquals(0xFF654321.toInt(), preferences.novelBackgroundColor.get())
        assertEquals(50, preferences.novelAutoScrollSpeed.get())
    }
}
