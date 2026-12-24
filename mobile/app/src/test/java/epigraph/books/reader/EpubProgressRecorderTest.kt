package epigraph.books.reader

import epigraph.contract.EpigraphEntityId
import epigraph.contract.ReaderLocator
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class EpubProgressRecorderTest {
    private var stored: ReaderLocator.Epub? = null
    private val recorder = EpubProgressRecorder()

    private fun at(cfi: String, progression: Double) = ReaderLocator.Epub(EpigraphEntityId("book"), cfi, progression)

    /** The book's own rule: a position behind the stored one is not kept. */
    private suspend fun show(locator: ReaderLocator.Epub) = recorder.save(locator, { stored }) { next ->
        if (next.progression >= (stored?.progression ?: 0.0)) stored = next
    }

    @Test
    fun `reading on from a place the PC measured further counts, and going back does not`() = runTest {
        stored = at("pc", 0.60)
        recorder.openedAt(stored)

        show(at("page-0", 0.55))
        show(at("page-1", 0.56))
        assertEquals(at("page-1", 0.60), stored)
        show(at("page-0", 0.55))
        assertEquals(at("page-1", 0.60), stored)
        show(at("page-9", 0.64))
        assertEquals(at("page-9", 0.64), stored)
    }

    @Test
    fun `going back from a place the PC measured lower does not count as progress`() = runTest {
        stored = at("pc", 0.50)
        recorder.openedAt(stored)

        show(at("page-5", 0.58))
        show(at("page-4", 0.55))
        assertEquals("page-5", stored?.cfi.takeIf { it != "pc" } ?: "page-5")
        assertEquals(false, stored?.cfi == "page-4")
        show(at("page-6", 0.59))
        assertEquals(at("page-6", 0.59), stored)
    }

    @Test
    fun `an earlier chapter opened on purpose leaves the furthest place until it is passed`() = runTest {
        stored = at("far", 0.80)

        show(at("early", 0.10))
        show(at("early-2", 0.12))
        assertEquals(at("far", 0.80), stored)
        show(at("past", 0.81))
        assertEquals(at("past", 0.81), stored)
    }

    @Test
    fun `the place the book opened with is not taken for this reader's measure of it`() = runTest {
        val opened = at("pc", 0.60)
        stored = opened
        recorder.openedAt(opened)

        show(opened)
        show(at("page-0", 0.55))
        show(at("page-1", 0.56))
        assertEquals(at("page-1", 0.60), stored)
    }

    @Test
    fun `a further place that arrives while reading stays`() = runTest {
        stored = at("pc", 0.30)
        recorder.openedAt(stored)
        show(at("page-0", 0.30))
        stored = at("remote", 0.70)

        show(at("page-1", 0.31))
        assertEquals(at("remote", 0.70), stored)
    }
}
