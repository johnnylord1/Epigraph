package epigraph.books.local

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import epigraph.contract.EpigraphEntityId
import epigraph.contract.ReaderLocator
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter

class LocalBookProgressFlowTest {
    private val sha256 = "a".repeat(64)
    private val bookId = "pdf:sha256:$sha256"
    private val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).also(Database.Schema::create)
    private val database = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
    private val repository = LocalBookRepositoryImpl(
        handler = AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO),
        mutations = mockk(),
    )

    @AfterEach
    fun closeDriver() = driver.close()

    @Test
    fun `a position written by sync reaches an observer that is already collecting`() = runBlocking {
        database.local_booksQueries.insert(
            bookId = bookId, contentType = "PDF", sha256 = sha256,
            displayName = "Synced book", author = null, description = null, coverPath = null,
            coverAssetSha256 = null, coverAssetByteSize = null, coverAssetMimeType = null,
            privatePath = "/books/$sha256.pdf", mimeType = "application/pdf", byteSize = 1,
            chapterCount = null, pageCount = 10, importedAt = 1, updatedAt = 1,
        )
        val seen = Channel<ReaderLocator?>(Channel.UNLIMITED)
        val observer = launch { repository.observeProgress(bookId).collect { seen.send(it) } }

        assertEquals(null, withTimeout(5_000) { seen.receive() })
        for ((index, readAt) in listOf(2 to 10L, 6 to 20L)) {
            val position = page(index)
            // The same query the sync bridge uses, so nothing goes through the repository.
            database.local_booksQueries.upsertProgress(
                bookId = bookId,
                locatorJson = Json.encodeToString(ReaderLocator.serializer(), position),
                progression = index / 10.0,
                updatedAt = readAt,
            )
            assertEquals(position, withTimeout(5_000) { seen.receive() })
        }
        observer.cancel()
    }

    private fun page(index: Int): ReaderLocator =
        ReaderLocator.Pdf(entityId = EpigraphEntityId(bookId), pageIndex = index, totalPages = 10)
}
