package epigraph.reader

import eu.kanade.tachiyomi.core.preference.InMemoryPreferenceStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import yokai.domain.ui.settings.ReaderPreferences

class EdgeBrightnessPreviewViewTest {
    @Test
    fun `overlap requires progress enabled and matching dock side`() {
        assertTrue(EdgeBrightnessPreviewInteraction.progressDockedOnSelectedEdge(true, true, 0))
        assertTrue(EdgeBrightnessPreviewInteraction.progressDockedOnSelectedEdge(true, false, 1))
        assertFalse(EdgeBrightnessPreviewInteraction.progressDockedOnSelectedEdge(false, true, 0))
        assertFalse(EdgeBrightnessPreviewInteraction.progressDockedOnSelectedEdge(true, true, 1))
    }

    @Test
    fun `drag sensitivity follows configured travel percent`() {
        val dy = -20f
        val at25 = EdgeBrightnessPreviewInteraction.valueAfterDrag(EdgeBrightnessConfig(rangePercent = 25), 10, dy, 100)
        val at150 = EdgeBrightnessPreviewInteraction.valueAfterDrag(EdgeBrightnessConfig(rangePercent = 150), 10, dy, 100)

        assertTrue(at25 > at150)
    }

    @Test
    fun `touches outside miniature screen are ignored`() {
        val screen = EdgeBrightnessRect(10f, 20f, 50f, 100f)

        assertTrue(EdgeBrightnessPreviewInteraction.isTouchInsideScreen(30f, 60f, screen))
        assertFalse(EdgeBrightnessPreviewInteraction.isTouchInsideScreen(5f, 60f, screen))
        assertFalse(EdgeBrightnessPreviewInteraction.isTouchInsideScreen(30f, 110f, screen))
    }

    @Test
    fun `preview simulation does not write reader brightness preference`() {
        val readerPreferences = ReaderPreferences(InMemoryPreferenceStore())
        readerPreferences.novelCustomBrightnessValue.set(36)
        val simulated = EdgeBrightnessPreviewInteraction.valueAfterDrag(EdgeBrightnessConfig(), 36, -16f, 100)

        assertTrue(simulated != 36)
        assertEquals(36, readerPreferences.novelCustomBrightnessValue.get())
    }
}
