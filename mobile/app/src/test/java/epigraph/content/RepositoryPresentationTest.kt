package epigraph.content

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class RepositoryPresentationTest {
    @Test
    fun `uses owner and repository for supported GitHub URL forms`() {
        assertEquals("keiyoushi/extensions", RepoPresentation.displayName(
            "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json",
        ))
        assertEquals("keiyoushi/extensions", RepoPresentation.displayName(
            "https://github.com/keiyoushi/extensions",
        ))
        assertEquals("keiyoushi/extensions", RepoPresentation.displayName(
            "https://keiyoushi.github.io/extensions/index.json",
        ))
        assertEquals("keiyoushi/keiyoushi.github.io", RepoPresentation.displayName(
            "https://keiyoushi.github.io/index.min.json",
        ))
        assertEquals("LNReader/plugins", RepoPresentation.displayName(
            "https://cdn.jsdelivr.net/gh/LNReader/plugins@v3.0.0/.dist/plugins.min.json",
        ))
        assertEquals("wwwmanga.example.org", RepoPresentation.displayName(
            "https://wwwmanga.example.org/index.json",
        ))
    }

    @Test
    fun `keeps repository metadata and derives a readable label for URL-like names`() {
        val url = "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json"
        assertEquals("Keiyoushi", RepoPresentation.displayName(url, "Keiyoushi"))
        assertEquals("keiyoushi/extensions", RepoPresentation.displayName(url, url))
        assertEquals("keiyoushi/extensions", RepoPresentation.displayName(
            "https://raw.githubusercontent.com/keiyoushi/extensions/repo",
            url,
        ))
        assertEquals("custom.example.org", RepoPresentation.displayName("https://custom.example.org/repository/index.json"))
    }

    @Test
    fun `derives owner avatar only for recognizable GitHub repositories`() {
        assertEquals(
            "https://github.com/keiyoushi.png?size=96",
            RepoPresentation.githubAvatarUrl("https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.json"),
        )
        assertEquals(
            "https://github.com/keiyoushi.png?size=96",
            RepoPresentation.githubAvatarUrl("https://www.github.com/keiyoushi/extensions"),
        )
        assertEquals(
            "https://github.com/keiyoushi.png?size=96",
            RepoPresentation.githubAvatarUrl("https://cdn.jsdelivr.net/gh/keiyoushi/extensions@main/index.json"),
        )
        assertEquals(null, RepoPresentation.githubAvatarUrl("https://custom.example.org/repository/index.json"))
    }
}
