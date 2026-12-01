package epigraph.sync.core.work

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BookAssetWorkPolicyTest {
    @Test
    fun `asset work only runs for the server and profile that scheduled it`() {
        assertTrue(BookAssetWorkPolicy.matchesPairing("server-a", "profile-a", "server-a", "profile-a"))
        assertFalse(BookAssetWorkPolicy.matchesPairing("server-a", "profile-a", "server-b", "profile-a"))
        assertFalse(BookAssetWorkPolicy.matchesPairing("server-a", "profile-a", "server-a", "profile-b"))
    }

    @Test
    fun `asset retries stop after the bounded attempt count`() {
        assertTrue(BookAssetWorkPolicy.shouldRetry(runAttemptCount = 0))
        assertTrue(BookAssetWorkPolicy.shouldRetry(runAttemptCount = BookAssetWorkPolicy.MAX_RETRIES - 1))
        assertFalse(BookAssetWorkPolicy.shouldRetry(runAttemptCount = BookAssetWorkPolicy.MAX_RETRIES))
    }
}
