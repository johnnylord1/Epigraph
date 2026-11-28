package epigraph.novel.plugin

import epigraph.novel.plugin.model.NovelPluginIndex
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class NovelPluginRepositoryOriginTest {
    @Test
    fun `legacy catalog and installed source cache decode without repo url`() {
        val json = Json { ignoreUnknownKeys = true }
        val legacyCatalog = """{"id":"plugin","name":"Plugin","site":"https://site.test","url":"https://site.test/plugin.js"}"""
        val legacySource = """{"id":"plugin","name":"Plugin","lang":"en","version":"1.0","siteUrl":"https://site.test"}"""

        assertNull(json.decodeFromString<NovelPluginIndex>(legacyCatalog).repoUrl)
        assertNull(json.decodeFromString<InstalledNovelSourceCache>(legacySource).repoUrl)
    }

    @Test
    fun `dedupe keeps the repository of the selected newer catalog entry`() {
        val repoA = NovelPluginIndex(
            id = "plugin", name = "Plugin", version = "1.0", url = "https://a.test/plugin.js", repoUrl = "https://a.test/index.json",
        )
        val repoB = NovelPluginIndex(
            id = "plugin", name = "Plugin", version = "2.0", url = "https://b.test/plugin.js", repoUrl = "https://b.test/index.json",
        )

        val selected = dedupeNovelPlugins(listOf(repoA, repoB)).single()

        assertEquals(repoB.url, selected.url)
        assertEquals(repoB.repoUrl, selected.repoUrl)
    }
}
