package epigraph.reader.comments

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class CommentsCountTest {

    @Test
    fun `parses an explicit count returned by evaluateJavascript`() {
        assertEquals(5, CommentsCount.parse("5"))
        assertEquals(5, CommentsCount.parse("\"5\""))
    }

    @Test
    fun `keeps an explicit zero distinct from an unknown count`() {
        assertEquals(0, CommentsCount.parse("0"))
        assertEquals(0, CommentsCount.parse("\"0\""))
        assertNull(CommentsCount.parse(null))
        assertNull(CommentsCount.parse("null"))
        assertNull(CommentsCount.parse("undefined"))
    }

    @Test
    fun `parses thousands separators in a serialized count`() {
        assertEquals(1_234, CommentsCount.parse("\"1,234\""))
        assertEquals(1_234_567, CommentsCount.parse("1.234.567"))
        assertEquals(1_234, CommentsCount.parse("1 234"))
    }

    @Test
    fun `does not turn labels or partial counts into totals`() {
        assertNull(CommentsCount.parse("Chapter 12"))
        assertNull(CommentsCount.parse("30 likes"))
        assertNull(CommentsCount.parse("1.2K"))
        assertNull(CommentsCount.parse(""))
    }
}
