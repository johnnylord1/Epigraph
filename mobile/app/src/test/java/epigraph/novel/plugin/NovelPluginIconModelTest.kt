package epigraph.novel.plugin

import java.io.File
import java.nio.file.Files
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class NovelPluginIconModelTest {
    @Test
    fun `prefers an existing local icon and falls back to the repository icon URL`() {
        val icon = Files.createTempFile("novel-plugin", ".png").toFile()
        try {
            assertEquals(icon, NovelPluginIconModel.preferred(icon, "https://example.org/icon.png"))
            assertEquals("https://example.org/icon.png", NovelPluginIconModel.preferred(File(icon.parentFile, "missing.png"), "https://example.org/icon.png"))
            assertNull(NovelPluginIconModel.preferred(null, null))
        } finally {
            icon.delete()
        }
    }
}
