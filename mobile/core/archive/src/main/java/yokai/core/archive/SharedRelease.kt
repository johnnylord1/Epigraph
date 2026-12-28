package yokai.core.archive

import java.io.Closeable
import java.io.IOException

/**
 * Runs [release] once, when it is closed and nobody uses the resource anymore.
 *
 * Leaving the reader closes an archive while pages may still be read from it on other threads. Freeing the
 * memory under them crashes the whole app, so the last one out frees it.
 */
class SharedRelease(private val release: () -> Unit) : Closeable {
    private var users = 0
    private var closed = false

    /** Every successful call must be paired with one [leave]. */
    @Synchronized
    fun enter() {
        if (closed) throw IOException("Archive is closed")
        users++
    }

    @Synchronized
    fun leave() {
        check(users > 0)
        users--
        if (closed && users == 0) release()
    }

    @Synchronized
    override fun close() {
        if (closed) return
        closed = true
        if (users == 0) release()
    }
}
