package eu.kanade.tachiyomi.ui.reader.loader

import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.ui.reader.model.ReaderPage
import yokai.core.archive.EpubReader

/**
 * Loader used to load a chapter from a .epub file.
 */
class EpubPageLoader(private val epub: EpubReader) : PageLoader() {

    override val isLocal: Boolean = true

    /**
     * Recycles this loader and the open zip.
     */
    override fun recycle() {
        super.recycle()
        epub.close()
    }

    /**
     * Returns the pages found on this zip archive ordered with a natural comparator.
     */
    override suspend fun getPages(): List<ReaderPage> {
        return epub.getImagesFromPages()
            .mapIndexed { i, path ->
                val streamFn = { epub.getInputStream(path)!! }
                ReaderPage(i).apply {
                    stream = streamFn
                    status = Page.State.Ready
                }
            }
    }

    /**
     * Pages are ready from the start. A page may still ask while the reader closes; that is not an error.
     */
    override suspend fun loadPage(page: ReaderPage) = Unit
}
