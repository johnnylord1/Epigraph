package epigraph.sync.v4

import epigraph.contract.PortableResolutionState
import epigraph.contract.PortableWorkRef
import epigraph.sync.portable.SqlDelightPortableBindingStore
import yokai.data.Database

/**
 * Names the work a local edit touched, so the next sync pass reads that work instead of the whole library.
 * A comic is named by the key its export uses. A novel's key needs its plugin, which only the novel export
 * knows, so it is named by its local id.
 */
object V4LocalEditKeys {
    private const val NOVEL_PREFIX = "novel-id:"

    fun novel(localMangaId: Long): String = "$NOVEL_PREFIX$localMangaId"

    /** The local id in a [novel] key, or null for a comic key (those start with a numeric source id). */
    fun novelId(key: String): Long? =
        if (key.startsWith(NOVEL_PREFIX)) key.substring(NOVEL_PREFIX.length).toLongOrNull() else null
}

/**
 * What an edit to [localMangaId] must read. Works received through Sync V4 or restored from a backup have no
 * older binding that tells a comic from a novel; those are named as both, and each export takes only its own.
 * Empty when the work is gone, which keeps the full pass.
 */
internal fun Database.localEditKeys(localMangaId: Long): Set<String> {
    val manga = mangasQueries.findById(localMangaId).executeAsOneOrNull() ?: return emptySet()
    val novel = isNovelWork(localMangaId)
    return buildSet {
        // Source 0 is an LNReader work, which the comic export leaves out.
        if (novel != true && manga.source != 0L) {
            add(V4PortableUrl.canonicalWorkKey(manga.source.toString(), manga.url))
        }
        if (novel != false || manga.source == 0L) add(V4LocalEditKeys.novel(localMangaId))
    }
}

/** A bound V3 work decides the content type; otherwise the legacy identity does. Null when neither knows. */
internal fun Database.isNovelWork(localMangaId: Long): Boolean? {
    val reference = localMangaId.toString()
    val bound = SqlDelightPortableBindingStore(this).workByLocalReference(reference)
        ?.takeIf { it.resolution.state == PortableResolutionState.BOUND }
        ?.ref
    if (bound is PortableWorkRef.Novel) return true
    if (bound is PortableWorkRef.Comic) return false
    return when {
        aethon_syncQueries.selectIdentityByLocalReference("NOVEL", reference).executeAsOneOrNull() != null -> true
        aethon_syncQueries.selectIdentityByLocalReference("MANGA", reference).executeAsOneOrNull() != null -> false
        else -> null
    }
}
