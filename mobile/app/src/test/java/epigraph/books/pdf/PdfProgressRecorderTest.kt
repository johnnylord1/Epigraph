package epigraph.books.pdf

import epigraph.contract.EpigraphEntityId
import epigraph.contract.ReaderLocator
import epigraph.contract.withDocumentMetrics
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PdfProgressRecorderTest {

    private val entityId = EpigraphEntityId("pdf:sha256:${"c".repeat(64)}")

    private fun page(index: Int, offset: Double = 0.0) =
        ReaderLocator.Pdf(entityId, pageIndex = index, pageOffset = offset).withDocumentMetrics(20)

    private class Sink {
        val writes = mutableListOf<Pair<ReaderLocator.Pdf, Long>>()
        var attempts = 0
        var failing = false
        var writeMillis = 0L

        suspend fun write(locator: ReaderLocator.Pdf, readAt: Long) {
            attempts++
            if (writeMillis > 0) delay(writeMillis)
            if (failing) error("database unavailable")
            writes += locator to readAt
        }
    }

    private fun TestScope.recorder(
        sink: Sink,
        clock: () -> Long,
        failures: MutableList<Throwable> = mutableListOf(),
    ) = PdfProgressRecorder(
        scope = this,
        dispatcher = StandardTestDispatcher(testScheduler),
        write = { locator, readAt -> sink.write(locator, readAt) },
        clock = clock,
        retryDelayMillis = 1_000,
        maxAttempts = 3,
        onFailure = { failures += it },
    )

    @Test
    fun `going back quickly writes the last page with the newest read time`() = runTest {
        val sink = Sink()
        var now = 1_000L
        val recorder = recorder(sink, clock = { now++ })

        recorder.commit(page(5))
        recorder.commit(page(6))
        recorder.commit(page(5))
        advanceUntilIdle()

        assertEquals(listOf(page(5) to 1_002L), sink.writes)
    }

    @Test
    fun `a slow database never lands an older page after a newer one`() = runTest {
        val sink = Sink().apply { writeMillis = 500 }
        var now = 1_000L
        val recorder = recorder(sink, clock = { now++ })

        recorder.commit(page(1))
        runCurrent()
        recorder.commit(page(2))
        recorder.commit(page(3))
        recorder.commit(page(2))
        advanceUntilIdle()

        assertEquals(listOf(page(1) to 1_000L, page(2) to 1_003L), sink.writes)
    }

    @Test
    fun `a pause without a move writes nothing and never writes a position twice`() = runTest {
        val sink = Sink()
        val recorder = recorder(sink, clock = { 1_000L })

        recorder.flush()
        advanceUntilIdle()
        assertTrue(sink.writes.isEmpty())

        recorder.commit(page(4))
        advanceUntilIdle()
        recorder.flush()
        recorder.flush()
        advanceUntilIdle()

        assertEquals(listOf(page(4) to 1_000L), sink.writes)
    }

    @Test
    fun `a scroll still moving is written only when the reader pauses`() = runTest {
        val sink = Sink()
        var now = 1_000L
        val recorder = recorder(sink, clock = { now++ })

        recorder.note(page(8))
        recorder.note(page(9))
        advanceUntilIdle()
        assertTrue(sink.writes.isEmpty())

        recorder.flush()
        advanceUntilIdle()

        assertEquals(listOf(page(9) to 1_001L), sink.writes)
    }

    @Test
    fun `read time is when the reader moved and keeps rising when the clock steps back`() = runTest {
        val sink = Sink()
        var now = 10_000L
        val recorder = recorder(sink, clock = { now })

        recorder.commit(page(1))
        now = 9_000L
        recorder.commit(page(2))
        now = 50_000L
        advanceUntilIdle()

        assertEquals(listOf(page(2) to 10_001L), sink.writes)
    }

    @Test
    fun `a scroll that settles where it was already recorded is not stamped again`() = runTest {
        val sink = Sink()
        var now = 1_000L
        val recorder = recorder(sink, clock = { now++ })

        recorder.commit(page(4, offset = 0.5))
        advanceUntilIdle()
        recorder.commit(page(4, offset = 0.5))
        recorder.note(page(4, offset = 0.5))
        recorder.flush()
        advanceUntilIdle()

        assertEquals(listOf(page(4, offset = 0.5) to 1_000L), sink.writes)
    }

    @Test
    fun `a failing database is retried a few times and the position waits for the next pause`() = runTest {
        val sink = Sink().apply { failing = true }
        val failures = mutableListOf<Throwable>()
        val recorder = recorder(sink, clock = { 1_000L }, failures = failures)

        recorder.commit(page(7))
        advanceUntilIdle()

        assertEquals(3, sink.attempts)
        assertEquals(3, failures.size)
        assertTrue(sink.writes.isEmpty())

        sink.failing = false
        recorder.flush()
        advanceUntilIdle()

        assertEquals(listOf(page(7) to 1_000L), sink.writes)
    }

    @Test
    fun `a move made while writes fail is the one written`() = runTest {
        val sink = Sink().apply { failing = true }
        var now = 1_000L
        val recorder = recorder(sink, clock = { now++ })

        recorder.commit(page(1))
        runCurrent()
        assertEquals(1, sink.attempts)
        recorder.commit(page(2))
        sink.failing = false
        advanceUntilIdle()

        assertEquals(listOf(page(2) to 1_001L), sink.writes)
    }
}
