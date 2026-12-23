package epigraph.sync

import epigraph.sync.v4.V4KeyIdentity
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

    /** The Core's `tests.rs` holds the same vectors. A change here needs one there. */
    @Test
    fun `a fragment is the key only when nothing else identifies the address`() {
        val vectors = mapOf(
            "#/titles/100151" to "/#/titles/100151",
            "/#/viewer/1009" to "/#/viewer/1009",
            "https://mangaplus.shueisha.co.jp/#/titles/100151" to "/#/titles/100151",
            "https://mirror.example#/titles/1" to "/#/titles/1",
            "  #/titles/1  " to "/#/titles/1",
            "#/a|b" to "/#/a%7Cb",
            "#/ação/1 2" to "/#/ação/1 2",
            "#/open?u=https://a.example/b#c" to "/#/open?u=https://a.example/b#c",
            "/#" to "/",
            "/" to "/",
            "/manga/one#top" to "/manga/one",
            "/?id=5#top" to "/?id=5",
        )

        for ((raw, expected) in vectors) {
            assertEquals(expected, V4PortableUrl.normalizePortableUrl(raw), raw)
        }
    }

    /** Same cases as the Core's `key_identity_tells_collapsed_and_fragment_keys_apart`. */
    @Test
    fun `key identity tells collapsed and fragment keys apart`() {
        val cases = listOf(
            Triple("comics", "comic.work", "344:/") to V4KeyIdentity.COLLAPSED,
            Triple("comics", "comic.history", "344:/") to V4KeyIdentity.COLLAPSED,
            Triple("comics", "comic.tracking", "344:/|2") to V4KeyIdentity.COLLAPSED,
            Triple("comics", "comic.category_assignment", "344:/|reading") to V4KeyIdentity.COLLAPSED,
            Triple("comics", "comic.chapter", "344:/|/") to V4KeyIdentity.COLLAPSED,
            Triple("comics", "comic.chapter", "344:/manga/a|/") to V4KeyIdentity.COLLAPSED,
            Triple("novels", "novel.bookmark", "plugin:/novel/a|/|0") to V4KeyIdentity.COLLAPSED,
            Triple("comics", "comic.work", "344:/#/titles/1") to V4KeyIdentity.FRAGMENT,
            Triple("comics", "comic.chapter", "344:/#/titles/1|/#/viewer/9") to V4KeyIdentity.FRAGMENT,
            Triple("comics", "comic.chapter", "344:/manga/a|/#/viewer/9") to V4KeyIdentity.FRAGMENT,
            Triple("novels", "novel.work", "plugin:/#/n/1") to V4KeyIdentity.FRAGMENT,
            Triple("comics", "comic.work", "344:/manga/a") to V4KeyIdentity.PATH,
            Triple("comics", "comic.chapter", "344:/manga/a|/manga/a/1") to V4KeyIdentity.PATH,
            Triple("comics", "comic.category", "a:/") to V4KeyIdentity.PATH,
            Triple("comics", "comic.category_assignment", "344:/manga/a|/") to V4KeyIdentity.PATH,
            Triple("extensions", "extension.repo", "comic:https://example.org/") to V4KeyIdentity.PATH,
        )

        for ((key, expected) in cases) {
            assertEquals(expected, V4PortableUrl.keyIdentity(key.first, key.second, key.third), key.toString())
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
