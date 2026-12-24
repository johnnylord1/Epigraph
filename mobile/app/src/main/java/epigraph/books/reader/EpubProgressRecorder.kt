package epigraph.books.reader

import epigraph.contract.ReaderLocator
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Saves where an EPUB is being read when the furthest place came from a reader that measures the
 * book differently, such as the PC's.
 *
 * The stored percentage of that place can be above or below what this reader measures for the same
 * page, so comparing the two would lose the next pages or take a page back for progress. While the
 * furthest place is the one the book was opened at, ahead and behind go by this reader's own measure
 * of it, and what is saved never counts less than what was stored.
 */
internal class EpubProgressRecorder {
    private val mutex = Mutex()

    /** The furthest place as stored, and this reader's measure of it once shown. */
    private var furthest: ReaderLocator.Epub? = null
    private var measured: Double? = null

    /** The book opens at its furthest place. */
    fun openedAt(place: ReaderLocator.Epub?) {
        furthest = place
        measured = null
    }

    suspend fun save(
        locator: ReaderLocator.Epub,
        load: suspend () -> ReaderLocator?,
        write: suspend (ReaderLocator.Epub) -> Unit,
    ) = mutex.withLock {
        val stored = load() as? ReaderLocator.Epub
        if (stored == null || stored != furthest) {
            write(locator)
            furthest = locator
            measured = locator.progression
            return@withLock
        }
        // The very place it was opened with or last saved: no page was shown since, so nothing to measure.
        if (locator === furthest) return@withLock
        val reference = measured ?: locator.progression.also { measured = it }
        if (locator.progression < reference) {
            // Reading behind it: the place stays and only the time of the last read moves.
            write(stored)
            return@withLock
        }
        val next = locator.copy(progression = maxOf(locator.progression, stored.progression))
        write(next)
        furthest = next
        measured = locator.progression
    }
}
