package epigraph.sync.v4

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.security.MessageDigest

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

/** Digests a whole library in steps, so a pass that has to make room for a newer edit stops early. */
internal suspend fun List<V4ItemDraft>.digested(): List<V4DigestedItem> {
    val context = currentCoroutineContext()
    return mapIndexed { index, draft ->
        if (index % 256 == 0) context.ensureActive()
        V4DigestedItem(draft.key, V4LocalDigest.of(draft), deleted = draft.deleted)
    }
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
