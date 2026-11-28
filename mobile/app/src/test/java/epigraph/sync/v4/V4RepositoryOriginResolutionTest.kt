package epigraph.sync.v4

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class V4RepositoryOriginResolutionTest {
    @Test
    fun `cold start resolves a comic repo only when one signer match exists`() {
        val resolved = resolveComicRepoUrl(
            installedRepoUrl = null,
            signatureHash = "signer-a",
            repos = listOf(
                V4ComicRepoOrigin("https://example.com/a/index.MIN.JSON/", "signer-a"),
                V4ComicRepoOrigin("https://example.com/b/", "signer-b"),
            ),
        )

        assertEquals("https://example.com/a/", resolved)
    }

    @Test
    fun `cold start omits ambiguous non-public and missing comic repo origins`() {
        assertNull(
            resolveComicRepoUrl(
                null,
                "signer-a",
                listOf(
                    V4ComicRepoOrigin("https://example.com/a", "signer-a"),
                    V4ComicRepoOrigin("https://example.com/b", "signer-a"),
                ),
            ),
        )
        assertNull(resolveComicRepoUrl("http://192.168.1.2/repo", "signer-a", emptyList()))
        assertNull(resolveComicRepoUrl(null, "", emptyList()))
    }
}
