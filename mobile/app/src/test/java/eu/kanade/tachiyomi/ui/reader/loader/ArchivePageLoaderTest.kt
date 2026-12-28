package eu.kanade.tachiyomi.ui.reader.loader

import eu.kanade.tachiyomi.ui.reader.model.ReaderPage
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Test

class ArchivePageLoaderTest {
    @Test
    fun `a page asking after the reader closed is not an error`() = runTest {
        val loader = ArchivePageLoader(mockk(relaxed = true))
        loader.recycle()
        loader.loadPage(ReaderPage(0))
    }
}
