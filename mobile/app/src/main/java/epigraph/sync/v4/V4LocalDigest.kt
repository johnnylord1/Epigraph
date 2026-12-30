package epigraph.sync.v4

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.security.MessageDigest
import java.util.stream.IntStream

/**
 * One entity as a bridge sees it locally, before any HLC is stamped on it. Exports stamp drafts
 * with fresh clocks; digests hash them. Because no clock lives here, a digest never changes when
 * only the HLC would.
 */
internal data class V4ItemDraft(
    val domain: String,
    val entityType: String,
    val entityKey: String,
    val payload: JsonElement = JsonNull,
    val deleted: Boolean = false,
) {
    val key: V4DigestKey get() = V4DigestKey(domain, entityType, entityKey)
}

internal data class V4DigestKey(val domain: String, val entityType: String, val entityKey: String)

/** A stored baseline digest. A deleted row records that the key was tombstoned on the Core. */
internal data class V4StoredDigest(val digest: String, val deleted: Boolean)

/** Drafts one task hashes before it checks for cancellation again. */
private const val PARALLEL_STEP = 1_024

/**
 * [map] on every processor, in the same order. Hashing or parsing a whole library is pure computation, so
 * it splits freely; it also stops early when the pass has to make room for a newer edit.
 */
internal suspend fun <T, R> List<T>.mapParallel(transform: (T) -> R): List<R> {
    if (size <= PARALLEL_STEP) return map(transform)
    return coroutineScope {
        (indices step PARALLEL_STEP).map { start ->
            async(Dispatchers.Default) {
                ensureActive()
                subList(start, minOf(start + PARALLEL_STEP, size)).map(transform)
            }
        }.awaitAll().flatten()
    }
}

/** [mapParallel] for code that holds the database transaction and so cannot suspend. */
internal fun <T, R : Any> List<T>.mapParallelBlocking(transform: (T) -> R?): List<R?> {
    if (size <= PARALLEL_STEP) return map(transform)
    val results = arrayOfNulls<Any>(size)
    IntStream.range(0, size).parallel().forEach { results[it] = transform(this[it]) }
    @Suppress("UNCHECKED_CAST")
    return results.asList() as List<R?>
}

internal suspend fun List<V4ItemDraft>.digested(): List<V4DigestedItem> = mapParallel { draft ->
    V4DigestedItem(draft.key, V4LocalDigest.of(draft), deleted = draft.deleted)
}

internal fun List<V4ItemDraft>.stamp(clock: V4HlcClock): List<V4OutgoingItem> = map { draft ->
    V4OutgoingItem(
        domain = draft.domain,
        entityType = draft.entityType,
        entityKey = draft.entityKey,
        deleted = draft.deleted,
        hlc = clock.next(),
        payload = draft.payload,
    )
}

/** Canonical JSON digest shared by every bridge: SHA-256 over sorted keys, HLC excluded. */
internal object V4LocalDigest {
    private val digest = ThreadLocal.withInitial { MessageDigest.getInstance("SHA-256") }
    private val builder = ThreadLocal.withInitial { StringBuilder(256) }
    private val HEX_CHARS = "0123456789abcdef".toCharArray()

    fun of(draft: V4ItemDraft): String {
        val canonical = checkNotNull(builder.get())
        canonical.setLength(0)
        canonical.append("{\"deleted\":")
        canonical.append(JsonPrimitive(draft.deleted))
        canonical.append(",\"domain\":")
        canonical.append(JsonPrimitive(draft.domain))
        canonical.append(",\"entityKey\":")
        canonical.append(JsonPrimitive(draft.entityKey))
        canonical.append(",\"entityType\":")
        canonical.append(JsonPrimitive(draft.entityType))
        canonical.append(",\"payload\":")
        canonical.appendCanonical(draft.payload)
        canonical.append('}')
        val bytes = canonical.toString().toByteArray(Charsets.UTF_8)
        val sha256 = checkNotNull(digest.get())
        sha256.reset()
        val hash = sha256.digest(bytes)
        val hex = CharArray(hash.size * 2)
        for (index in hash.indices) {
            val value = hash[index].toInt() and 0xff
            hex[index * 2] = HEX_CHARS[value ushr 4]
            hex[index * 2 + 1] = HEX_CHARS[value and 0x0f]
        }
        return String(hex)
    }

    fun canonicalJson(element: JsonElement): String = buildString { appendCanonical(element) }

    private fun StringBuilder.appendCanonical(element: JsonElement) {
        when (element) {
            is JsonObject -> {
                append('{')
                var previous: String? = null
                var alreadySorted = true
                for (key in element.keys) {
                    if (previous != null && previous > key) {
                        alreadySorted = false
                        break
                    }
                    previous = key
                }
                if (alreadySorted) {
                    element.entries.forEachIndexed { index, entry ->
                        if (index > 0) append(',')
                        append(JsonPrimitive(entry.key).toString())
                        append(':')
                        appendCanonical(entry.value)
                    }
                } else {
                    element.keys.sorted().forEachIndexed { index, key ->
                        if (index > 0) append(',')
                        append(JsonPrimitive(key).toString())
                        append(':')
                        appendCanonical(element.getValue(key))
                    }
                }
                append('}')
            }
            is JsonArray -> {
                append('[')
                element.forEachIndexed { index, item ->
                    if (index > 0) append(',')
                    appendCanonical(item)
                }
                append(']')
            }
            is JsonPrimitive -> append(element.toString())
        }
    }
}
