package exh.util

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ThrottleLatestTest {
    @Test
    fun `the first works follow an empty library at once and the rest are spaced`() = runTest {
        val library = flow {
            emit(0)
            for (works in 1..20) {
                delay(100)
                emit(works)
            }
        }

        val shown = library.throttleLatest(930L) { it > 0 }.map { it to currentTime }.toList()

        assertEquals(listOf(0 to 0L, 1 to 100L, 10 to 1_030L, 19 to 1_960L, 20 to 2_890L), shown)
    }
}
