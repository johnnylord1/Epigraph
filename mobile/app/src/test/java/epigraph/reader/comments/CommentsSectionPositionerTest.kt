package epigraph.reader.comments

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CommentsSectionPositionerTest {
    @Test
    fun `positioning script is a single attempt and never activates page controls`() {
        val script = CommentsSectionPositioner.script(darkSurface = true, darkening = true)

        assertTrue(CommentsSectionPositioner.GRACE_ATTEMPTS < CommentsSectionPositioner.FALLBACK_ATTEMPTS)
        assertTrue(CommentsSectionPositioner.FALLBACK_ATTEMPTS < CommentsSectionPositioner.MAX_ATTEMPTS)
        assertFalse(script.contains("setTimeout"))
        assertFalse(script.contains("setInterval"))
        assertTrue(script.contains("click to reveal comments"))
        assertTrue(script.contains("#wpdcom"))
        assertTrue(script.contains("scrollIntoView"))
        assertFalse(script.contains("window.scrollTo"))
        assertFalse(Regex("\\.click\\s*\\(").containsMatchIn(script))
        assertFalse(Regex("\\.submit\\s*\\(").containsMatchIn(script))
    }

    @Test
    fun `positioning script narrows the page only to a found discussion`() {
        val script = CommentsSectionPositioner.script(darkSurface = true, darkening = false)

        assertTrue(script.contains("if (!keep || keep === document.body || keep === root) return 'none';"))
        assertTrue(script.contains("data-epigraph-comments-ready"))
        assertTrue(script.contains(":not([data-epigraph-comments] *)"))
        assertTrue(script.contains("const darkSurface = true;"))
        assertTrue(script.contains("const darkening = false;"))
        assertTrue(script.contains("return ('ready ' + pageColor).trim();"))
        assertTrue(
            CommentsSectionPositioner.script(darkSurface = false, darkening = false)
                .contains("const darkSurface = false;"),
        )
    }

    @Test
    fun `results report a found discussion and the page colour to take on`() {
        assertNull(CommentsSectionPositioner.parse(null))
        assertNull(CommentsSectionPositioner.parse("null"))
        assertNull(CommentsSectionPositioner.parse("\"none\""))

        assertEquals(CommentsSectionPositioner.Located(null), CommentsSectionPositioner.parse("\"ready\""))
        assertEquals(
            CommentsSectionPositioner.Located(0xFF1A2B3C.toInt()),
            CommentsSectionPositioner.parse("\"ready #1a2b3c\""),
        )
        // Anything but a plain sRGB hex leaves the reader surface in place.
        assertEquals(CommentsSectionPositioner.Located(null), CommentsSectionPositioner.parse("\"ready red\""))
    }
}
