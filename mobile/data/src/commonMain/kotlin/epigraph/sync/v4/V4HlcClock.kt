package epigraph.sync.v4

import kotlinx.serialization.Serializable
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import kotlin.math.max

/**
 * Hybrid Logical Clock (HLC) matching `desktop/src-tauri/src/syncd/v4/hlc.rs`.
 */
@Serializable
data class V4Hlc(
    val tsMs: Long,
    val counter: Long = 0L,
    val deviceId: String,
) : Comparable<V4Hlc> {
    override fun compareTo(other: V4Hlc): Int {
        val tsCmp = tsMs.compareTo(other.tsMs)
        if (tsCmp != 0) return tsCmp
        val counterCmp = counter.compareTo(other.counter)
        if (counterCmp != 0) return counterCmp
        return deviceId.compareTo(other.deviceId)
    }
}

/**
 * Thread-safe monotonic HLC generator calibrated against the Core server clock so offline edits
 * from a phone with clock drift still reconcile cleanly upon reconnecting to LAN.
 */
class V4HlcClock(
    private val deviceId: String,
    private val wallClockMs: () -> Long = System::currentTimeMillis,
    initialLastTsMs: Long = 0L,
    initialLastCounter: Long = 0L,
    initialClockOffsetMs: Long = 0L,
) {
    private val lock = Any()
    private var lastTsMs: Long = initialLastTsMs
    private var lastCounter: Long = initialLastCounter
    private var clockOffsetMs: Long = initialClockOffsetMs

    fun calibrateServerTime(serverTimeMs: Long) {
        if (serverTimeMs <= 0L) return
        synchronized(lock) {
            clockOffsetMs = serverTimeMs - wallClockMs()
        }
    }

    fun currentOffsetMs(): Long = synchronized(lock) { clockOffsetMs }

    fun next(): V4Hlc = synchronized(lock) {
        val physicalMs = max(1L, wallClockMs() + clockOffsetMs)
        if (physicalMs > lastTsMs) {
            lastTsMs = physicalMs
            lastCounter = 0L
        } else {
            lastCounter += 1L
        }
        V4Hlc(tsMs = lastTsMs, counter = lastCounter, deviceId = deviceId)
    }

    fun observe(remote: V4Hlc): V4Hlc = synchronized(lock) {
        val physicalMs = max(1L, wallClockMs() + clockOffsetMs)
        val maxTs = max(physicalMs, max(lastTsMs, remote.tsMs))
        lastCounter = when {
            maxTs == lastTsMs && maxTs == remote.tsMs -> max(lastCounter, remote.counter) + 1L
            maxTs == lastTsMs -> lastCounter + 1L
            maxTs == remote.tsMs -> remote.counter + 1L
            else -> 0L
        }
        lastTsMs = maxTs
        V4Hlc(tsMs = lastTsMs, counter = lastCounter, deviceId = deviceId)
    }

    fun snapshotState(): Triple<Long, Long, Long> = synchronized(lock) {
        Triple(lastTsMs, lastCounter, clockOffsetMs)
    }
}

enum class V4KeyIdentity {
    /** Identified by path and query, as every version understands. Also any key without an address. */
    PATH,

    /** Identified by the fragment. Older versions compute a different key for the same URL. */
    FRAGMENT,

    /**
     * A bare `/`: older versions dropped the fragment, so every work of such a source shared this key.
     * It names no particular work or chapter, so nothing may be read or written through it.
     */
    COLLAPSED,
}

/**
 * Canonical portable URL and key normalization matching Rust `v4/hlc.rs` byte-for-byte.
 * Strips host/scheme and transient query params like `?style=list` or `utm_*`.
 *
 * The fragment is dropped, unless it is all that tells the address apart: when the rest is just
 * `/`, the key is `/#` plus the fragment as written (`#/titles/100151` -> `/#/titles/100151`).
 * `|` separates key parts, so a fragment carries it as `%7C`.
 */
object V4PortableUrl {
    private val TRANSIENT_QUERY_PARAMS = setOf(
        "style",
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content",
        "fbclid",
        "gclid",
        "ref",
    )

    fun normalizePortableUrl(raw: String): String {
        if (isAlreadyNormalizedRelativePath(raw)) return raw
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return ""
        val normalized = normalizeAddress(trimmed.substringBefore('#'))
        val fragment = trimmed.substringAfter('#', missingDelimiterValue = "")
        return if (normalized == "/" && fragment.isNotEmpty()) "/#${fragment.replace("|", "%7C")}" else normalized
    }

    private fun normalizeAddress(trimmed: String): String {
        val parsed = runCatching {
            val candidate = if (trimmed.contains("://")) {
                trimmed
            } else if (trimmed.startsWith("/")) {
                "https://epigraph.invalid$trimmed"
            } else {
                "https://epigraph.invalid/$trimmed"
            }
            URI(candidate)
        }.getOrNull() ?: return normalizePathSegments(trimmed)

        val path = normalizePathSegments(parsed.rawPath ?: "/")
        val rawQuery = parsed.rawQuery
        if (rawQuery.isNullOrEmpty()) return path

        val keptParams = rawQuery.split('&')
            .filter { it.isNotEmpty() }
            .mapNotNull { pair ->
                val idx = pair.indexOf('=')
                val rawKey = if (idx >= 0) pair.substring(0, idx) else pair
                val rawVal = if (idx >= 0) pair.substring(idx + 1) else ""
                val key = decodeQueryComponent(rawKey)
                val value = decodeQueryComponent(rawVal)
                if (key.lowercase() in TRANSIENT_QUERY_PARAMS) {
                    null
                } else {
                    key to value
                }
            }
            .sortedWith(compareBy<Pair<String, String>>({ it.first }, { it.second }))

        if (keptParams.isEmpty()) return path
        val encoded = keptParams.joinToString("&") { (k, v) ->
            "${encodeQueryComponent(k)}=${encodeQueryComponent(v)}"
        }
        return "$path?$encoded"
    }

    private fun isAlreadyNormalizedRelativePath(raw: String): Boolean {
        if (raw.length == 0 || raw[0] != '/' || raw.contains("//")) return false
        if (raw.length > 1 && raw[raw.length - 1] == '/') return false
        if (raw.contains("://") || raw.contains('?') || raw.contains('#') || raw.contains('%')) return false
        for (character in raw) {
            if (character.isWhitespace() || character.isISOControl()) return false
        }
        return true
    }

    fun canonicalWorkKey(sourceOrPluginId: String, rawUrl: String): String =
        "${sourceOrPluginId.trim()}:${normalizePortableUrl(rawUrl)}"

    fun canonicalChapterKey(workKey: String, rawChapterUrl: String): String =
        "${workKey.trim()}|${normalizePortableUrl(rawChapterUrl)}"

    /** Matches Rust `key_identity`: how the addresses inside a comic or novel record key tell works apart. */
    fun keyIdentity(domain: String, entityType: String, entityKey: String): V4KeyIdentity {
        if (domain != "comics" && domain != "novels" || entityType.endsWith(".category")) return V4KeyIdentity.PATH
        val work = entityKey.substringBefore('|')
        val chapter = if (entityType.endsWith(".chapter") || entityType.endsWith(".bookmark")) {
            entityKey.substringAfter('|', missingDelimiterValue = "").substringBefore('|')
        } else {
            ""
        }
        return when {
            work.endsWith(":/") || chapter == "/" -> V4KeyIdentity.COLLAPSED
            ":/#" in work || chapter.startsWith("/#") -> V4KeyIdentity.FRAGMENT
            else -> V4KeyIdentity.PATH
        }
    }

    private fun normalizePathSegments(rawPath: String): String {
        val out = StringBuilder(rawPath.length + 1)
        var prevSlash = false
        for (ch in rawPath) {
            if (ch == '/') {
                if (!prevSlash) {
                    out.append('/')
                    prevSlash = true
                }
            } else {
                out.append(ch)
                prevSlash = false
            }
        }
        if (out.isEmpty() || out[0] != '/') {
            out.insert(0, '/')
        }
        while (out.length > 1 && out[out.length - 1] == '/') {
            out.deleteCharAt(out.length - 1)
        }
        return out.toString()
    }

    private fun decodeQueryComponent(raw: String): String =
        runCatching { URLDecoder.decode(raw, "UTF-8") }.getOrDefault(raw)

    private fun encodeQueryComponent(raw: String): String =
        URLEncoder.encode(raw, "UTF-8")
}
