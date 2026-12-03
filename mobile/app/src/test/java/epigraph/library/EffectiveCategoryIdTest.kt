package epigraph.library

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class EffectiveCategoryIdTest {
    @Test
    fun `uncategorized and stale works route to valid configured category without duplicates`() {
        val known = setOf(2, 5)

        assertEquals(5, effectiveCategoryId(0, known, fallbackCategoryId = 5))
        assertEquals(5, effectiveCategoryId(99, known, fallbackCategoryId = 5))
        assertEquals(2, effectiveCategoryId(2, known, fallbackCategoryId = 5))
        assertEquals(listOf(5), effectiveCategoryIds(emptyList(), known, fallbackCategoryId = 5))
        assertEquals(listOf(5, 2), effectiveCategoryIds(listOf(0, 99, 5, 2), known, fallbackCategoryId = 5))
    }

    @Test
    fun `books and novels show the configured category instead of a virtual default header`() {
        assertEquals(
            listOf(5, 2),
            presentEffectiveCategoryIds(
                novelCategoryIds = listOf(0, 5),
                bookAssignments = listOf(emptyList(), listOf(0, 99, 2)),
                knownCategoryIds = setOf(2, 5),
                fallbackCategoryId = 5,
            ),
        )
    }

    @Test
    fun `virtual default id 0 still routes to configured category even if 0 is in the header key set`() {
        val headerKeysWithDefault = setOf(0, 2, 5)

        assertEquals(5, effectiveCategoryId(0, headerKeysWithDefault, fallbackCategoryId = 5))
        assertEquals(2, effectiveCategoryId(2, headerKeysWithDefault, fallbackCategoryId = 5))
    }

    @Test
    fun `invalid configured category keeps virtual default fallback`() {
        val known = setOf(2)
        val fallback = 0

        assertEquals(0, effectiveCategoryId(99, known, fallback))
        assertEquals(listOf(0), effectiveCategoryIds(emptyList(), known, fallback))
    }
}
