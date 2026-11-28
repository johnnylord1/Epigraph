package epigraph.novel.plugin

import java.io.File

/** Returns an installed plugin's local icon when available, otherwise its public icon URL. */
object NovelPluginIconModel {
    fun preferred(iconFile: File?, iconUrl: String?): Any? =
        iconFile?.takeIf(File::isFile) ?: iconUrl?.takeIf(String::isNotBlank)
}
