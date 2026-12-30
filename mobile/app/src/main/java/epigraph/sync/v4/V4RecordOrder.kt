package epigraph.sync.v4

/**
 * Works and folders first, so a batch cut anywhere never applies a chapter before the work that holds it.
 * Their folder assignments come next: a library that is still arriving is shown in its folders from the start.
 */
internal fun List<V4WireRecord>.dependenciesFirst(): List<V4WireRecord> = sortedBy {
    when {
        it.entityType.endsWith(".work") || it.entityType.endsWith(".category") -> 0
        it.entityType.endsWith(".category_assignment") -> 1
        else -> 2
    }
}
