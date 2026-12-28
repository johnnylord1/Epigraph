package yokai.core.archive

import java.io.IOException
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class SharedReleaseTest {
    private var released = 0
    private val shared = SharedRelease { released++ }

    @Test
    fun `closing while someone still reads waits for the last one`() {
        shared.enter()
        shared.enter()
        shared.close()
        shared.leave()
        assertEquals(0, released)
        shared.leave()
        assertEquals(1, released)
    }

    @Test
    fun `closing twice releases once`() {
        shared.enter()
        shared.leave()
        shared.close()
        shared.close()
        assertEquals(1, released)
    }

    @Test
    fun `nothing new starts after closing`() {
        shared.close()
        assertThrows(IOException::class.java) { shared.enter() }
        assertEquals(1, released)
    }
}
