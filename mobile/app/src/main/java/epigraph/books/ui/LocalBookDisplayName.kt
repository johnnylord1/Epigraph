package epigraph.books.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Provider metadata can block; cancellation must not become a fallback result for a closed view. */
internal suspend fun resolveLocalBookDisplayName(
    fallbackName: String,
    dispatcher: CoroutineDispatcher = Dispatchers.IO,
    readMetadata: () -> String?,
): String {
    val name = withContext(dispatcher) {
        try {
            readMetadata()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }
    }
    return name?.ifBlank { fallbackName } ?: fallbackName
}
