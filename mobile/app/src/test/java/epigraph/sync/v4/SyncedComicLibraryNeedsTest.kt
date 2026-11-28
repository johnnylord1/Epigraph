package epigraph.sync.v4

import eu.kanade.tachiyomi.extension.model.Extension
import epigraph.sync.core.protocol.CoreExtensionDescriptor
import epigraph.sync.core.protocol.CoreExtensionInventory
import epigraph.sync.core.protocol.CoreExtensionSource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class SyncedComicLibraryNeedsTest {
    @Test
    fun `reports only missing synced packages serving local library sources`() {
        val inventory = CoreExtensionInventory(
            schemaVersion = 1,
            serverId = "server",
            profileId = "main",
            runtimeFingerprint = "v4",
            generatedAtMs = 1,
            extensions = listOf(
                extension("pkg.in.library", 1),
                extension("pkg.not.in.library", 2),
                extension("pkg.already.installed", 3),
            ),
        )

        assertEquals(
            setOf("pkg.in.library"),
            neededSyncedComicPackages(
                inventory = inventory,
                librarySourceIds = setOf(1L),
                installedPackages = setOf("pkg.already.installed"),
            ),
        )
    }

    @Test
    fun `uses local public catalog source ids for older synced records without source ids`() {
        val inventory = CoreExtensionInventory(
            schemaVersion = 1,
            serverId = "server",
            profileId = "main",
            runtimeFingerprint = "v4",
            generatedAtMs = 1,
            extensions = listOf(
                CoreExtensionDescriptor("pkg.legacy", "Legacy", "1", "1.0", sources = emptyList()),
            ),
        )
        val catalogItem = Extension.Available(
            name = "Legacy Reader",
            pkgName = "pkg.legacy",
            versionName = "1.0",
            versionCode = 1,
            libVersion = 1.0,
            lang = "en",
            isNsfw = false,
            apkName = "legacy.apk",
            iconUrl = "https://repo.test/icon.png",
            sources = listOf(Extension.AvailableSource("Legacy", 99, "en", "https://legacy.test")),
        )

        assertEquals(
            setOf("pkg.legacy"),
            neededSyncedComicPackages(
                inventory = inventory,
                librarySourceIds = setOf(99L),
                installedPackages = emptySet(),
                availableExtensions = listOf(catalogItem),
            ),
        )
    }

    private fun extension(packageName: String, sourceId: Long) = CoreExtensionDescriptor(
        packageName = packageName,
        displayName = packageName,
        versionCode = "1",
        versionName = "1.0",
        sources = listOf(CoreExtensionSource(sourceId.toString(), packageName, "en")),
    )
}
