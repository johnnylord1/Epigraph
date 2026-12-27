package eu.kanade.tachiyomi.util.chapter

import yokai.util.koin.get
import eu.kanade.tachiyomi.data.database.models.Chapter
import eu.kanade.tachiyomi.data.database.models.chapterOrder
import eu.kanade.tachiyomi.data.database.models.isNovel
import eu.kanade.tachiyomi.data.database.models.sortDescending
import eu.kanade.tachiyomi.data.preference.PreferencesHelper
import eu.kanade.tachiyomi.domain.manga.models.Manga
import eu.kanade.tachiyomi.util.lang.compareToCaseInsensitiveNaturalOrder

class ChapterSort(val manga: Manga, val chapterFilter: ChapterFilter = get(), val preferences: PreferencesHelper = get()) {

    private val isNovel by lazy { manga.isNovel() }

    fun <T : Chapter> getChaptersSorted(
        rawChapters: List<T>,
        andFiltered: Boolean = true,
        filterForReader: Boolean = false,
        currentChapter: T? = null,
    ): List<T> {
        val chapters = when {
            filterForReader -> chapterFilter.filterChaptersForReader(
                rawChapters,
                manga,
                currentChapter,
            )
            andFiltered -> chapterFilter.filterChapters(rawChapters, manga)
            else -> rawChapters
        }

        return chapters.sortedWith(sortComparator())
    }

    /**
     * The chapter Continue opens: the furthest one being read, else the one after the furthest read,
     * else a skipped one, or null when everything is read. A chapter only opened and scrolled a little
     * does not count as being read. The desktop follows the same rule (resumeChapter.ts).
     */
    fun <T : Chapter> getNextUnreadChapter(rawChapters: List<T>, andFiltered: Boolean = true): T? {
        val chapters = when {
            andFiltered -> chapterFilter.filterChapters(rawChapters, manga)
            else -> rawChapters
        }

        val sorted = chapters.sortedWith(sortComparator(true))
        val furthest = sorted.indexOfLast { it.read || readFraction(it) >= STARTED_CHAPTER }
        if (furthest >= 0 && !sorted[furthest].read) return sorted[furthest]
        return sorted.drop(furthest + 1).firstOrNull() ?: sorted.find { !it.read }
    }

    /** How much of an unread chapter is behind the reader, 0 to 1. */
    private fun readFraction(chapter: Chapter): Float {
        val last = chapter.last_page_read
        return when {
            last <= 0 -> 0f
            isNovel -> last / 100f
            chapter.pages_left > 0 -> (last + 1f) / (last + chapter.pages_left)
            // A place from another device can arrive without the number of pages.
            else -> if (last + 1 >= STARTED_PAGES) STARTED_CHAPTER else 0f
        }
    }

    fun <T : Chapter> sortComparator(ignoreAsc: Boolean = false): Comparator<T> {
        val sortDescending = !ignoreAsc && manga.sortDescending(preferences)
        // Chapters restored from a backup or the Core share source order 0 until the source list
        // is fetched; their number keeps them in reading order meanwhile.
        val newestFirst: (T, T) -> Int = { c1, c2 ->
            c1.source_order.compareTo(c2.source_order).takeIf { it != 0 }
                ?: c2.chapter_number.compareTo(c1.chapter_number)
        }
        val sortFunction: (T, T) -> Int =
            when (manga.chapterOrder(preferences)) {
                Manga.CHAPTER_SORTING_SOURCE -> when (sortDescending) {
                    true -> newestFirst
                    false -> { c1, c2 -> newestFirst(c2, c1) }
                }
                Manga.CHAPTER_SORTING_NUMBER -> when (sortDescending) {
                    true -> { c1, c2 -> c2.chapter_number.toString().compareToCaseInsensitiveNaturalOrder(c1.chapter_number.toString()) }
                    false -> { c1, c2 -> c1.chapter_number.toString().compareToCaseInsensitiveNaturalOrder(c2.chapter_number.toString()) }
                }
                Manga.CHAPTER_SORTING_UPLOAD_DATE -> when (sortDescending) {
                    true -> { c1, c2 -> c2.date_upload.compareTo(c1.date_upload) }
                    false -> { c1, c2 -> c1.date_upload.compareTo(c2.date_upload) }
                }
                else -> newestFirst
            }
        return Comparator(sortFunction)
    }

    private companion object {
        const val STARTED_CHAPTER = 0.25f
        const val STARTED_PAGES = 5
    }
}
