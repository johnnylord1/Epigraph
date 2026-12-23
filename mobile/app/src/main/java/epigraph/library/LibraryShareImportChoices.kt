package epigraph.library

/** Only a retained Activity instance's work choices; never a saved-instance or disk format. */
internal class LibraryShareImportWorkChoices {
    private val originalSelectionByWork = mutableMapOf<String, Boolean>()

    /**
     * Selecting an alternative records false for the original. Alternative matches themselves
     * are transient: after recreation, do not silently import a different source instead.
     */
    fun record(workKey: String, selectOriginal: Boolean) {
        originalSelectionByWork[workKey] = selectOriginal
    }

    fun restoreOriginal(workKey: String, isReady: Boolean): Boolean? =
        if (isReady) originalSelectionByWork[workKey] else null

    fun forget(workKey: String) {
        originalSelectionByWork.remove(workKey)
    }

    fun useOriginalIfRecorded(workKey: String, selected: Boolean) {
        if (workKey in originalSelectionByWork) record(workKey, selected)
    }

    fun retainOnly(workKeys: Set<String>) {
        originalSelectionByWork.keys.retainAll(workKeys)
    }
}

internal fun validShareImportExtraCategoryIds(
    savedIds: Iterable<Int>,
    availableIds: Iterable<Int>,
    defaultId: Int,
): Set<Int> = savedIds.toSet().intersect(availableIds.filter { it > 0 && it != defaultId }.toSet())
