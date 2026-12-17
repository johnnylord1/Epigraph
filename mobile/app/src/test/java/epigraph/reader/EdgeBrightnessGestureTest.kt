package epigraph.reader

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class EdgeBrightnessGestureTest {
    @Test
    fun `default width matches current strip and narrow windows cap at a quarter`() {
        val full = EdgeBrightnessConfig().geometry(1000, 2000, density = 1f)
        assertEquals(28f, full.left)
        assertEquals(14f, 1000f - EdgeBrightnessConfig(widthPercent = 50).geometry(1000, 2000, 1f).right)

        val narrow = EdgeBrightnessConfig(widthPercent = 250).geometry(100, 1000, 1f)
        assertEquals(20f, 100f - narrow.right)
        assertTrue(100f - narrow.right <= 25f)
    }

    @Test
    fun `height is anchored top center or bottom within system insets`() {
        val default = EdgeBrightnessConfig().geometry(1000, 1000, 1f, topInset = 100, bottomInset = 20).verticalRange
        assertEquals(152.8f, default.start, 0.01f)
        assertEquals(927.2f, default.endInclusive, 0.01f)
        assertRange(EdgeBrightnessConfig(heightPercent = 30, verticalPosition = 0).geometry(1000, 1000, 1f, 100, 20).verticalRange, 100f, 364f)
        assertRange(EdgeBrightnessConfig(heightPercent = 30).geometry(1000, 1000, 1f, 100, 20).verticalRange, 408f, 672f)
        assertRange(EdgeBrightnessConfig(heightPercent = 30, verticalPosition = 2).geometry(1000, 1000, 1f, 100, 20).verticalRange, 716f, 980f)
    }

    @Test
    fun `edge matching honors selected side and excludes progress bar bounds`() {
        val left = EdgeBrightnessConfig(side = 0).geometry(1000, 1000, 1f)
        val right = EdgeBrightnessConfig(side = 1).geometry(1000, 1000, 1f)
        assertTrue(left.contains(10f, 500f))
        assertFalse(left.contains(990f, 500f))
        assertTrue(right.contains(990f, 500f))
        assertFalse(right.contains(10f, 500f))
        assertFalse(left.contains(10f, 500f, excluded = EdgeBrightnessRect(0f, 400f, 30f, 600f)))
    }

    @Test
    fun `drag sensitivity sweeps configured range and skips system zero`() {
        val config = EdgeBrightnessConfig(rangePercent = 80)
        assertEquals(175f, config.valueDelta(dy = -800f, windowHeight = 1000))
        assertEquals(700f, EdgeBrightnessConfig(rangePercent = 25).valueDelta(dy = -1000f, windowHeight = 1000))
        assertEquals(116.66667f, EdgeBrightnessConfig(rangePercent = 150).valueDelta(dy = -1000f, windowHeight = 1000), 0.01f)
        assertEquals(100, config.applyDelta(anchor = 95, delta = 1000f))
        assertEquals(-75, config.applyDelta(anchor = -70, delta = -1000f))
        assertEquals(1, config.applyDelta(anchor = -1, delta = 1f))
        assertEquals(-1, config.applyDelta(anchor = 1, delta = -1f))
    }

    @Test
    fun `travel span clamps to supported range and matches drag sensitivity`() {
        assertEquals(250f, EdgeBrightnessConfig(rangePercent = 25).travelSpanPx(1000))
        assertEquals(800f, EdgeBrightnessConfig(rangePercent = 80).travelSpanPx(1000))
        assertEquals(1500f, EdgeBrightnessConfig(rangePercent = 150).travelSpanPx(1000))
        assertEquals(250f, EdgeBrightnessConfig(rangePercent = -20).travelSpanPx(1000))
        assertEquals(1500f, EdgeBrightnessConfig(rangePercent = 900).travelSpanPx(1000))
        assertEquals(0f, EdgeBrightnessConfig().travelSpanPx(-1))
        assertEquals(-175f, EdgeBrightnessConfig(rangePercent = 80).valueDelta(800f, 1000), 0.001f)
    }

    @Test
    fun `preview geometry stays within safe screen bounds for clamped dimensions`() {
        val geometry = EdgeBrightnessConfig(widthPercent = 250, heightPercent = 100, verticalPosition = 2)
            .geometry(100, 1000, density = 1f, topInset = 80, bottomInset = 40)
        assertTrue(geometry.left >= 0f)
        assertTrue(geometry.right <= 100f)
        assertTrue(geometry.verticalRange.start >= 80f)
        assertEquals(960f, geometry.verticalRange.endInclusive)
        assertTrue(geometry.verticalRange.start <= geometry.verticalRange.endInclusive)
    }

    private fun assertRange(actual: ClosedFloatingPointRange<Float>, start: Float, end: Float) {
        assertEquals(start, actual.start, 0.01f)
        assertEquals(end, actual.endInclusive, 0.01f)
    }
}
