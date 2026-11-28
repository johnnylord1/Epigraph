package epigraph.content

import java.net.URI

/** Display-only repository labels and GitHub avatars. These values are never persisted or synced. */
object RepoPresentation {
    private val MANIFEST_FILENAMES = setOf(
        "index.min.json",
        "index.json",
        "index.pb",
        "plugins.min.json",
        "plugins.json",
        "repo.json",
    )

    fun displayName(url: String, storedName: String? = null): String {
        val name = storedName?.trim().orEmpty()
        if (name.isNotEmpty() && !sameAddress(name, url) && !looksLikeUrl(name)) return name

        val uri = runCatching { URI(url.trim()) }.getOrNull()
        val host = uri?.host?.lowercase()?.removePrefix("www.")
            ?: return url.trim().ifBlank { "Repository" }
        val segments = uri.path.orEmpty().split('/').filter(String::isNotBlank)
        val ownerAndRepo = when (host) {
            "github.com", "raw.githubusercontent.com" ->
                segments.takeIf { it.size >= 2 }?.let { it[0] to it[1] }
            "cdn.jsdelivr.net" -> {
                if (segments.firstOrNull() == "gh" && segments.size >= 3) {
                    val repo = segments[2].substringBefore('@')
                    (segments[1] to repo).takeIf { repo.isNotBlank() }
                } else null
            }
            else -> null
        }
        if (ownerAndRepo != null) return "${ownerAndRepo.first}/${ownerAndRepo.second}"

        if (host.endsWith(".github.io")) {
            val owner = host.removeSuffix(".github.io").takeIf(String::isNotBlank)
            if (owner != null) {
                val repo = segments.firstOrNull()?.takeUnless { it.lowercase() in MANIFEST_FILENAMES }
                    ?: "$owner.github.io"
                return "$owner/$repo"
            }
        }
        return host
    }

    fun githubAvatarUrl(url: String): String? {
        val uri = runCatching { URI(url.trim()) }.getOrNull() ?: return null
        val host = uri.host?.lowercase()?.removePrefix("www.") ?: return null
        val segments = uri.path.orEmpty().split('/').filter(String::isNotBlank)
        val owner = when (host) {
            "github.com", "raw.githubusercontent.com" -> segments.firstOrNull()
            "cdn.jsdelivr.net" -> segments.takeIf { it.firstOrNull() == "gh" }?.getOrNull(1)
            else -> host.takeIf { it.endsWith(".github.io") }?.removeSuffix(".github.io")
        }?.takeIf { it.matches(Regex("[A-Za-z0-9-]+")) } ?: return null
        return "https://github.com/$owner.png?size=96"
    }

    private fun looksLikeUrl(value: String): Boolean =
        value.startsWith("http://", ignoreCase = true) || value.startsWith("https://", ignoreCase = true)

    private fun sameAddress(name: String, url: String): Boolean =
        name.trim().trimEnd('/').equals(url.trim().trimEnd('/'), ignoreCase = true)
}
