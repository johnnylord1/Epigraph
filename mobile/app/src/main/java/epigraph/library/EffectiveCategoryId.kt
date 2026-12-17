package epigraph.library

/** Routes missing, virtual Default (0), and stale assignments into the configured category when that category exists. */
internal fun effectiveCategoryId(categoryId: Int, knownCategoryIds: Set<Int>, fallbackCategoryId: Int): Int =
    categoryId.takeIf { it > 0 && it in knownCategoryIds } ?: fallbackCategoryId

/** A work may have several categories; an empty assignment behaves like category 0. */
internal fun effectiveCategoryIds(
    categoryIds: List<Int>,
    knownCategoryIds: Set<Int>,
    fallbackCategoryId: Int,
): List<Int> = categoryIds.ifEmpty { listOf(0) }
    .map { effectiveCategoryId(it, knownCategoryIds, fallbackCategoryId) }
    .distinct()

/** Visible Books & novels headers: occupied folders first, then empty user folders. */
internal fun presentEffectiveCategoryIds(
    novelCategoryIds: List<Int>,
    bookAssignments: List<List<Int>>,
    knownCategoryIds: Set<Int>,
    fallbackCategoryId: Int,
): List<Int> {
    val occupied = (
        novelCategoryIds.map { effectiveCategoryId(it, knownCategoryIds, fallbackCategoryId) } +
            bookAssignments.flatMap { effectiveCategoryIds(it, knownCategoryIds, fallbackCategoryId) }
        ).distinct()
    if (occupied.isEmpty()) return emptyList()
    return (occupied + knownCategoryIds.filter { it > 0 }).distinct()
}
