package epigraph.sync

import epigraph.sync.v4.V4PortableUrl
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder

class V4PortableUrlCompatibilityTest {
    @Test
    fun `clean relative paths return the original string`() {
        val clean = String(charArrayOf('/', 'm', 'a', 'n', 'g', 'a', '/', '1'))

        assertSame(clean, V4PortableUrl.normalizePortableUrl(clean))
    }

    @Test
    fun `portable url normalization remains byte identical for fast paths and URI edge cases`() {
        val inputs = listOf(
            "/manga/one",
            "/",
            "/a//b/",
            "manga/one?style=list&b=2&a=1",
            "https://mirror.example/manga/one/?utm_source=x&b=a+b",
            "/manga/%2F/one",
            "/manga/%zz/one",
            "/a b",
            "/a#fragment",
            "https://mirror.example/a?REF=x&keep=%2F",
            "//mirror.example/a",
            "",
            "  /trimmed/  ",
        )

        for (input in inputs) {
            assertEquals(legacyNormalize(input), V4PortableUrl.normalizePortableUrl(input), input)
        }
    }

    private fun legacyNormalize(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return ""
        val parsed = runCatching {
            val candidate = if (trimmed.contains("://")) trimmed
            else if (trimmed.startsWith("/")) "https://epigraph.invalid$trimmed"
            else "https://epigraph.invalid/$trimmed"
            URI(candidate)
        }.getOrNull() ?: return normalizePathSegments(trimmed)
        val path = normalizePathSegments(parsed.rawPath ?: "/")
        val rawQuery = parsed.rawQuery
        if (rawQuery.isNullOrEmpty()) return path
        val kept = rawQuery.split('&').filter { it.isNotEmpty() }.mapNotNull { pair ->
            val idx = pair.indexOf('=')
            val key = decode(if (idx >= 0) pair.substring(0, idx) else pair)
            val value = decode(if (idx >= 0) pair.substring(idx + 1) else "")
            if (key.lowercase() in setOf("style", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "ref")) {
                null
            } else key to value
        }.sortedWith(compareBy<Pair<String, String>>({ it.first }, { it.second }))
        if (kept.isEmpty()) return path
        return path + "?" + kept.joinToString("&") { (key, value) -> "${encode(key)}=${encode(value)}" }
    }

    private fun normalizePathSegments(rawPath: String): String {
        val out = StringBuilder(rawPath.length + 1)
        var previousSlash = false
        for (ch in rawPath.substringBefore('#')) {
            if (ch == '/') {
                if (!previousSlash) out.append(ch)
                previousSlash = true
            } else {
                out.append(ch)
                previousSlash = false
            }
        }
        if (out.isEmpty() || out[0] != '/') out.insert(0, '/')
        while (out.length > 1 && out[out.length - 1] == '/') out.deleteCharAt(out.length - 1)
        return out.toString()
    }

    private fun decode(value: String) = runCatching { URLDecoder.decode(value, "UTF-8") }.getOrDefault(value)
    private fun encode(value: String) = URLEncoder.encode(value, "UTF-8")
}
