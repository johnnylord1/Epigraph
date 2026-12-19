package epigraph.books.pdf

import epigraph.contract.ReaderLocator
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Keeps the PDF reader's position as the reader moved, and writes only that.
 *
 * Each position is stamped when the reader moved there, not when it is written, and only the
 * newest one waiting is written, one write at a time. A layout change, a render or a pause records
 * nothing, so a position the reader merely shows again never looks newer than it is.
 *
 * [write] must not hold the Activity: the scope outlives it, so the last position still lands
 * after the reader closes. It throws when the position was not stored.
 */
internal class PdfProgressRecorder(
    private val scope: CoroutineScope,
    private val dispatcher: CoroutineDispatcher,
    private val write: suspend (locator: ReaderLocator.Pdf, readAtEpochMillis: Long) -> Unit,
    private val clock: () -> Long = System::currentTimeMillis,
    private val retryDelayMillis: Long = 1_000,
    private val maxAttempts: Int = 3,
    private val onFailure: (Throwable) -> Unit = {},
) {
    private class Entry(val locator: ReaderLocator.Pdf, val readAt: Long, val sequence: Long)

    private val lock = Any()
    private var lastStamp = -1L
    private var sequence = 0L

    /** The newest position recorded, written or not; a repeat of it is no new move. */
    private var recorded: ReaderLocator.Pdf? = null
    private var pending: Entry? = null
    private var draining = false

    init {
        require(maxAttempts > 0) { "a position needs at least one write attempt" }
        require(retryDelayMillis >= 0) { "retry delay must not be negative" }
    }

    /** The reader moved to [locator] (a page turn, a jump, a scroll that came to rest): write it. */
    fun commit(locator: ReaderLocator.Pdf) {
        record(locator)
        flush()
    }

    /** The reader is still scrolling through [locator]: kept for [flush], not written yet. */
    fun note(locator: ReaderLocator.Pdf) {
        record(locator)
    }

    /** Writes the position still waiting, if any; nothing moved means nothing is written. */
    fun flush() {
        synchronized(lock) {
            if (pending == null || draining) return
            draining = true
        }
        val job = scope.launch(dispatcher) { drain() }
        // A scope cancelled before the drain ran leaves nothing running to clear the flag.
        job.invokeOnCompletion { cause ->
            if (cause != null) synchronized(lock) { draining = false }
        }
    }

    private fun record(locator: ReaderLocator.Pdf) {
        synchronized(lock) {
            if (locator == recorded) return
            val stamp = maxOf(clock(), lastStamp + 1)
            lastStamp = stamp
            recorded = locator
            pending = Entry(locator, stamp, ++sequence)
        }
    }

    private suspend fun drain() {
        var attemptedSequence = -1L
        var attempts = 0
        while (true) {
            val entry = synchronized(lock) {
                pending ?: run {
                    draining = false
                    return
                }
            }
            if (entry.sequence != attemptedSequence) {
                attemptedSequence = entry.sequence
                attempts = 0
            }
            val failure = try {
                write(entry.locator, entry.readAt)
                null
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Throwable) {
                error
            }
            if (failure == null) {
                synchronized(lock) { if (pending === entry) pending = null }
                continue
            }
            onFailure(failure)
            attempts++
            if (attempts >= maxAttempts) {
                synchronized(lock) {
                    // Kept for the next move or pause; a newer position gets its own attempts now.
                    if (pending === entry) {
                        draining = false
                        return
                    }
                }
            } else {
                delay(retryDelayMillis)
            }
        }
    }
}
