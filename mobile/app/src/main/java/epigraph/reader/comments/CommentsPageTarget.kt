package epigraph.reader.comments

import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.util.Locale

/** Validates a public web page target before it is loaded into the comments WebView. */
object CommentsPageTarget {
    fun normalize(rawUrl: String?): String? {
        val value = rawUrl?.trim()?.takeIf(String::isNotEmpty) ?: return null
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
        if (scheme != "https" && scheme != "http") return null
        if (uri.rawUserInfo != null) return null

        val host = uri.host?.takeIf(String::isNotEmpty) ?: return null
        if (isPrivateOrLocalHost(host)) return null

        return uri.toASCIIString()
    }

    private fun isPrivateOrLocalHost(host: String): Boolean {
        val name = host.trim('[', ']').trimEnd('.').lowercase(Locale.ROOT)
        if (
            name == "localhost" ||
            name.endsWith(".localhost") ||
            name.endsWith(".local") ||
            name.endsWith(".invalid")
        ) {
            return true
        }

        if (':' !in name && !name.matches(Regex("[0-9.]+"))) return false
        val address = runCatching { InetAddress.getByName(name) }.getOrNull() ?: return true
        if (
            address.isAnyLocalAddress ||
            address.isLoopbackAddress ||
            address.isLinkLocalAddress ||
            address.isSiteLocalAddress ||
            address.isMulticastAddress
        ) {
            return true
        }

        if (address is Inet6Address) {
            val bytes = address.address
            val uniqueLocal = (bytes[0].toInt() and 0xFE) == 0xFC
            val ipv4Mapped = bytes.take(10).all { it == 0.toByte() } &&
                bytes[10] == 0xFF.toByte() && bytes[11] == 0xFF.toByte()
            if (uniqueLocal) return true
            if (ipv4Mapped) {
                val mapped = InetAddress.getByAddress(bytes.copyOfRange(12, 16))
                if (
                    mapped.isAnyLocalAddress || mapped.isLoopbackAddress || mapped.isLinkLocalAddress ||
                    mapped.isSiteLocalAddress || mapped.isMulticastAddress
                ) {
                    return true
                }
            }
        }

        return false
    }
}
