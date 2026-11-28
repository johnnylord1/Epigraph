package epigraph.sync.core.extensions

import epigraph.sync.core.protocol.CoreExtensionInventory
import epigraph.sync.v4.V4ComicDependencyReader
import eu.kanade.tachiyomi.extension.ExtensionManager
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import yokai.domain.extension.repo.interactor.GetExtensionRepo

class ExtensionReconciliationCoordinatorTest {
    @Test
    fun `background V4 fallback reads local parity while review can refresh the catalog`() = runTest {
        val extensions = mockk<ExtensionManager>()
        every { extensions.isInitialized } returns MutableStateFlow(true)
        every { extensions.installedExtensionsFlow } returns MutableStateFlow(emptyList())
        every { extensions.untrustedExtensionsFlow } returns MutableStateFlow(emptyList())
        every { extensions.availableExtensionsFlow } returns MutableStateFlow(emptyList())
        coEvery { extensions.findAvailableExtensions() } returns true
        val repositories = mockk<GetExtensionRepo>()
        coEvery { repositories.getAll() } returns emptyList()
        val reader = mockk<V4ComicDependencyReader>()
        coEvery { reader.read("server", "main") } returns CoreExtensionInventory(
            schemaVersion = 1,
            serverId = "server",
            profileId = "main",
            runtimeFingerprint = "local",
            generatedAtMs = 1,
            extensions = emptyList(),
        )
        val store = mockk<ExtensionReconciliationStore>()
        every { store.save(any()) } returns false
        val coordinator = ExtensionReconciliationCoordinator(
            extensions, store, mockk(), mockk(relaxed = true), mockk(), repositories,
            v4ComicDependencies = reader,
        )

        val background = coordinator.refreshFromV4("server", "main", compareRepositories = false)
        assertEquals("server", background?.serverId)
        coVerify(exactly = 0) { extensions.findAvailableExtensions() }

        val review = coordinator.refreshFromV4("server", "main")
        assertEquals("main", review?.profileId)
        coVerify(exactly = 1) { extensions.findAvailableExtensions() }
    }
}
