package epigraph.reader.comments

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class MangaPlusCommentsTargetTest {
    @Test
    fun `official viewer URLs map to public comments and discard query and fragment`() {
        assertEquals(
            "https://mangaplus.shueisha.co.jp/comments/1000486",
            MangaPlusCommentsTarget.normalize(
                "https://mangaplus.shueisha.co.jp/viewer/1000486?lang=en#page=4",
            ),
        )
    }

    @Test
    fun `only an exact official host and integer viewer path are rewritten`() {
        val unchanged = listOf(
            "https://mangaplus.shueisha.co.jp.evil.test/viewer/1000486",
            "https://mangaplus.shueisha.co.jp@evil.test/viewer/1000486",
            "https://user@mangaplus.shueisha.co.jp/viewer/1000486",
            "https://mangaplus.shueisha.co.jp/viewer/1000486/extra",
            "https://mangaplus.shueisha.co.jp/viewer/abc",
            "https://mangaplus.shueisha.co.jp/viewer/1.5",
            "https://mangaplus.shueisha.co.jp:444/viewer/1000486",
            "https://other-extension.test/viewer/1000486",
        )

        unchanged.forEach { url ->
            assertEquals(url, MangaPlusCommentsTarget.normalize(url), url)
        }
    }
}
