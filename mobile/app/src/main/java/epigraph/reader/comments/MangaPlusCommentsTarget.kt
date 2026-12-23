package epigraph.reader.comments

import java.net.URI
import java.util.Locale

/** Selects MANGA Plus's public comments page for an official viewer URL. */
internal object MangaPlusCommentsTarget {
    private const val HOST = "mangaplus.shueisha.co.jp"
    private val viewerPath = Regex("/viewer/([0-9]+)")

    /**
     * Rewrites only an official MANGA Plus viewer URL. Other extension URLs are returned as-is.
     * Query and fragment belong to the viewer URL and are omitted from the public comments target.
     */
    fun normalize(url: String): String {
        val uri = runCatching { URI(url) }.getOrNull() ?: return url
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return url
        if (scheme != "https" && scheme != "http") return url
        if (uri.rawUserInfo != null) return url
        if (uri.host?.equals(HOST, ignoreCase = true) != true) return url
        val defaultPort = if (scheme == "https") 443 else 80
        if (uri.port != -1 && uri.port != defaultPort) return url

        val id = viewerPath.matchEntire(uri.rawPath.orEmpty())?.groupValues?.get(1) ?: return url
        return "https://$HOST/comments/$id"
    }
}
