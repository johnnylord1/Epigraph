package epigraph.reader.comments

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class CommentsPageTargetTest {
    @Test
    fun `accepts absolute web urls without embedded credentials`() {
        assertEquals(
            "https://novels.example/chapter/42",
            CommentsPageTarget.normalize(" https://novels.example/chapter/42 "),
        )
    }

    @Test
    fun `rejects opaque and unsafe web urls`() {
        listOf(
            null,
            "",
            "suwayomi:desktop:1:profile:main:chapter:42",
            "file:///data/local/tmp/chapter.html",
            "javascript:alert(1)",
            "intent://open#Intent;scheme=https;end",
            "https://reader:secret@novels.example/chapter/42",
            "https://localhost/chapter/42",
            "https://127.0.0.1/chapter/42",
            "https://192.168.1.10/chapter/42",
        ).forEach { url ->
            assertNull(CommentsPageTarget.normalize(url), "Expected $url to be rejected")
        }
    }
}
