package epigraph.books.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class LocalBookDisplayNameTest {
    @Test
    fun `query runs once off the UI thread and returns to the caller`() = runBlocking {
        dispatcher("fake-ui").use { ui ->
            dispatcher("fake-saf-io").use { io ->
                val ioThread = withContext(io) { Thread.currentThread() }
                withContext(ui) {
                    val uiThread = Thread.currentThread()
                    assertNotSame(uiThread, ioThread)
                    var calls = 0
                    val name = resolveLocalBookDisplayName("fallback", io) {
                        assertSame(ioThread, Thread.currentThread())
                        calls++
                        "example.epub"
                    }
                    assertSame(uiThread, Thread.currentThread())
                    assertEquals(1, calls)
                    assertEquals("example.epub", name)
                }
            }
        }
    }

    @Test
    fun `blank unavailable or failed display name uses fallback`() = runBlocking {
        dispatcher("fake-saf-io").use { io ->
            assertEquals("fallback", resolveLocalBookDisplayName("fallback", io) { null })
            assertEquals("fallback", resolveLocalBookDisplayName("fallback", io) { "  " })
            assertEquals("fallback", resolveLocalBookDisplayName("fallback", io) { throw SecurityException() })
        }
    }

    @Test
    fun `closing a view discards a late result from a blocked provider`() = runBlocking {
        dispatcher("fake-ui").use { ui ->
            dispatcher("fake-saf-io").use { io ->
                val queryStarted = CompletableDeferred<Unit>()
                val mayReturn = CountDownLatch(1)
                var inspected = false
                var providerReturned = false
                val view = launch(ui) {
                    resolveLocalBookDisplayName("fallback", io) {
                        queryStarted.complete(Unit)
                        check(mayReturn.await(5, TimeUnit.SECONDS))
                        providerReturned = true
                        "example.epub"
                    }
                    inspected = true
                }
                try {
                    withTimeout(5_000) { queryStarted.await() }
                    withContext(ui) { view.cancel() }
                } finally {
                    mayReturn.countDown()
                }
                withTimeout(5_000) { view.join() }
                assertTrue(providerReturned)
                assertTrue(view.isCancelled)
                assertFalse(inspected)
            }
        }
    }

    @Test
    fun `cancellation is never converted to a fallback name`() = runBlocking {
        dispatcher("fake-saf-io").use { io ->
            var resumed = false
            val view = launch {
                resolveLocalBookDisplayName("fallback", io) { throw CancellationException("cancelled") }
                resumed = true
            }
            view.join()
            assertTrue(view.isCancelled)
            assertFalse(resumed)
        }
    }

    private fun dispatcher(name: String) =
        Executors.newSingleThreadExecutor { job -> Thread(job, name) }.asCoroutineDispatcher()
}
