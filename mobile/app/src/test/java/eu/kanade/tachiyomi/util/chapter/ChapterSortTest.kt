package eu.kanade.tachiyomi.util.chapter

import eu.kanade.tachiyomi.data.database.models.Chapter
import eu.kanade.tachiyomi.data.database.models.isNovel
import eu.kanade.tachiyomi.domain.manga.models.Manga
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class ChapterSortTest {

    @Test
    fun `chapters sharing source order zero keep their number order`() {
        val chapters = listOf(3f, 1f, 4f, 2f).map { chapter(sourceOrder = 0, number = it) }

        assertEquals(listOf(4f, 3f, 2f, 1f), sorted(chapters, descending = true))
        assertEquals(listOf(1f, 2f, 3f, 4f), sorted(chapters, descending = false))
    }

    @Test
    fun `distinct source order still decides`() {
        val chapters = listOf(
            chapter(sourceOrder = 1, number = 1f),
            chapter(sourceOrder = 0, number = 2f),
            chapter(sourceOrder = 2, number = 9f),
        )

        assertEquals(listOf(2f, 1f, 9f), sorted(chapters, descending = true))
    }

    @Test
    fun `a chapter opened far ahead and scrolled a little is not the one to continue`() {
        assertEquals(4f, next(read(1), read(2), read(3), pages(4, 0), pages(5, 0), pages(6, 2)))
        assertEquals(1f, next(pages(1, 0), pages(2, 0), pages(3, 3)))
    }

    @Test
    fun `continues the furthest chapter being read`() {
        assertEquals(6f, next(read(1), pages(2, 10), pages(3, 0), pages(6, 5)))
    }

    @Test
    fun `a skipped chapter does not pull Continue back until the end`() {
        assertEquals(4f, next(read(1), pages(2, 0), read(3), pages(4, 0)))
        assertEquals(2f, next(read(1), pages(2, 0), read(3)))
        assertEquals(null, next(read(1), read(2)))
    }

    @Test
    fun `goes by a few pages while the number of pages is unknown`() {
        fun ahead(lastPage: Int) = pages(3, 0).apply { last_page_read = lastPage }

        assertEquals(2f, next(read(1), pages(2, 0), ahead(2)))
        assertEquals(3f, next(read(1), pages(2, 0), ahead(4)))
    }

    @Test
    fun `a novel goes by the percent read`() {
        fun ahead(percent: Int) = pages(3, 0).apply { last_page_read = percent }

        assertEquals(2f, next(read(1), pages(2, 0), ahead(10), novel = true))
        assertEquals(3f, next(read(1), pages(2, 0), ahead(30), novel = true))
    }

    private fun next(vararg chapters: Chapter, novel: Boolean = false): Float? {
        val manga = mockk<Manga> {
            every { usesLocalSort } returns true
            every { sorting } returns Manga.CHAPTER_SORTING_SOURCE
        }
        val mangaFile = "eu.kanade.tachiyomi.data.database.models.MangaKt"
        mockkStatic(mangaFile)
        try {
            every { manga.isNovel(any()) } returns novel
            return ChapterSort(manga, chapterFilter = mockk(), preferences = mockk())
                .getNextUnreadChapter(chapters.toList(), andFiltered = false)?.chapter_number
        } finally {
            unmockkStatic(mangaFile)
        }
    }

    private fun read(number: Int) = chapter(sourceOrder = 0, number = number.toFloat()).apply { read = true }

    /** An unread chapter of twenty pages, [count] of them behind the reader. */
    private fun pages(number: Int, count: Int) = chapter(sourceOrder = 0, number = number.toFloat()).apply {
        if (count > 0) {
            last_page_read = count - 1
            pages_left = 20 - last_page_read
        }
    }

    private fun sorted(chapters: List<Chapter>, descending: Boolean): List<Float> {
        val manga = mockk<Manga> {
            every { usesLocalSort } returns true
            every { sorting } returns Manga.CHAPTER_SORTING_SOURCE
            every { sortDescending } returns descending
        }
        val sort = ChapterSort(manga, chapterFilter = mockk(), preferences = mockk())
        return chapters.sortedWith(sort.sortComparator()).map { it.chapter_number }
    }

    private fun chapter(sourceOrder: Int, number: Float) = Chapter.create().apply {
        source_order = sourceOrder
        chapter_number = number
    }
}
