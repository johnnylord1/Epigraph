package epigraph.sync.core.assets
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.memoColumnAdapter

import epigraph.sync.core.credentials.CoreCredentialSession
import epigraph.sync.core.credentials.CoreCredentialStore
import epigraph.sync.core.session.CoreEndpointResolver
import epigraph.sync.core.session.CoreSessionTransportFactory
import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import io.mockk.mockk
import java.io.File
import java.io.IOException
import java.io.ByteArrayInputStream
import java.security.MessageDigest
import java.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database

class BookAssetCoordinatorTest {
    @TempDir
    lateinit var directory: File

    private val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).also(Database.Schema::create)
    private val database = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
    private val handler = AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO)
    private val coordinator by lazy {
        BookAssetCoordinator(
            database = handler,
            credentials = mockk<CoreCredentialStore>(),
            endpoints = mockk<CoreEndpointResolver>(),
            transports = mockk<CoreSessionTransportFactory>(),
            coverStorageDirectory = File(directory, "covers"),
            maxAssetBytes = 1024,
        )
    }

    @AfterEach
    fun closeDriver() = driver.close()

    @Test
    fun `pending publication uploads before becoming available`() = runTest {
        val bytes = "immutable epub".toByteArray()
        val sha256 = sha256(bytes)
        val source = File(directory, "$sha256.epub").apply { writeBytes(bytes) }
        insertPending(sha256, bytes.size.toLong(), source.absolutePath)
        val client = RecordingUploadClient(sha256)

        val report = session().use { credentials ->
            coordinator.drainPendingUploads(client, credentials, nowEpochMillis = 2_000)
        }

        assertEquals(BookAssetDrainReport(1, 1, 0, 0), report)
        assertArrayEquals(bytes, client.uploadedBytes)
        val manifest = database.aethon_syncQueries.selectAssetManifest(sha256).executeAsOne()
        assertEquals("AVAILABLE", manifest.state)
        assertEquals(true, manifest.remote_available)
        assertEquals(source.absolutePath, manifest.local_uri)
    }

    @Test
    fun `network failure keeps publication pending for a later wake`() = runTest {
        val bytes = "retry epub".toByteArray()
        val sha256 = sha256(bytes)
        val source = File(directory, "$sha256.epub").apply { writeBytes(bytes) }
        insertPending(sha256, bytes.size.toLong(), source.absolutePath)

        val report = session().use { credentials ->
            coordinator.drainPendingUploads(FailingClient, credentials, nowEpochMillis = 2_000)
        }

        assertEquals(BookAssetDrainReport(1, 0, 1, 0), report)
        val manifest = database.aethon_syncQueries.selectAssetManifest(sha256).executeAsOne()
        assertEquals("PENDING_UPLOAD", manifest.state)
        assertEquals(false, manifest.remote_available)
    }

    @Test
    fun `missing local publication is blocked without publishing metadata`() = runTest {
        val sha256 = "a".repeat(64)
        insertPending(sha256, 123, File(directory, "missing.epub").absolutePath)

        val report = session().use { credentials ->
            coordinator.drainPendingUploads(RecordingUploadClient(sha256), credentials, nowEpochMillis = 2_000)
        }

        assertEquals(BookAssetDrainReport(1, 0, 0, 1), report)
        val manifest = database.aethon_syncQueries.selectAssetManifest(sha256).executeAsOne()
        assertEquals("ERROR", manifest.state)
        assertEquals(false, manifest.remote_available)
        // A missing local file is a terminal, user-recoverable state. Keeping it in the ready
        // count would wake WorkManager forever without any bytes that could be uploaded.
        assertEquals(0, database.aethon_syncQueries.pendingAssetUploadCount().executeAsOne())
    }

    @Test
    fun `pending publication downloads atomically and updates its local path`() = runTest {
        val bytes = "synced epub bytes".toByteArray()
        val sha256 = sha256(bytes)
        val bookId = "epub:sha256:$sha256"
        val path = File(directory, "books/$sha256.epub")
        database.local_booksQueries.insert(
            bookId = bookId, contentType = "EPUB", sha256 = sha256,
            displayName = "Synced book", author = null, description = null, coverPath = null,
            coverAssetSha256 = null, coverAssetByteSize = null, coverAssetMimeType = null,
            privatePath = path.absolutePath, mimeType = "application/epub+zip", byteSize = bytes.size.toLong(),
            chapterCount = null, pageCount = null, importedAt = 1, updatedAt = 1,
        )
        database.aethon_syncQueries.insertAssetManifest(
            sha256 = sha256, contentType = "EPUB", byteSize = bytes.size.toLong(),
            mimeType = "application/epub+zip", localUri = null, remoteAvailable = true,
            state = "PENDING_DOWNLOAD", updatedAt = 1,
        )
        val client = PublicationDownloadClient(sha256, bytes)

        val report = session().use { credentials ->
            coordinator.drainPendingPublicationDownloads(client, credentials, nowEpochMillis = 2_000)
        }

        assertEquals(BookAssetDrainReport(1, 1, 0, 0), report)
        assertArrayEquals(bytes, path.readBytes())
        val manifest = database.aethon_syncQueries.selectAssetManifest(sha256).executeAsOne()
        assertEquals("AVAILABLE", manifest.state)
        assertEquals(path.absolutePath, manifest.local_uri)

        // Disconnecting / forgetting Core removes credentials; the downloaded book must still open offline.
        val offlineCoordinator = BookAssetCoordinator(
            database = handler,
            credentials = mockk<CoreCredentialStore>().also { io.mockk.every { it.load() } returns null },
            endpoints = mockk<CoreEndpointResolver>(),
            transports = mockk<CoreSessionTransportFactory>(),
            coverStorageDirectory = File(directory, "covers"),
            maxAssetBytes = 1024,
        )
        assertEquals(path.absolutePath, offlineCoordinator.ensurePublicationAvailable(bookId).absolutePath)
    }

    @Test
    fun `already synced books queue their cover while the publication is still missing`() = runTest {
        database.v4_syncQueries.upsertV4SyncState("server", "main", 1, 0, null, 0, 0, 0, 1, 1)
        val bookSha = "a".repeat(64)
        val bookId = "epub:sha256:$bookSha"
        val cover = Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVn0AAAAASUVORK5CYII=",
        )
        val coverSha = sha256(cover)
        val path = File(directory, "$bookSha.epub")
        database.local_booksQueries.insert(
            bookId = bookId, contentType = "EPUB", sha256 = bookSha,
            displayName = "Synced book", author = null, description = null, coverPath = null,
            coverAssetSha256 = coverSha, coverAssetByteSize = cover.size.toLong(), coverAssetMimeType = "image/png",
            privatePath = path.absolutePath, mimeType = "application/epub+zip", byteSize = 19,
            chapterCount = null, pageCount = null, importedAt = 1, updatedAt = 1,
        )
        database.aethon_syncQueries.insertAssetManifest(
            sha256 = bookSha, contentType = "EPUB", byteSize = 19, mimeType = "application/epub+zip",
            localUri = null, remoteAvailable = true, state = "PENDING_DOWNLOAD", updatedAt = 1,
        )
        val coverClient = PublicationDownloadClient(coverSha, cover)
        val client = object : CoreAssetHttpClient {
            override suspend fun execute(
                request: CoreAssetHttpRequest,
                uploadBody: CoreAssetUploadBody?,
            ): CoreAssetHttpResponse =
                if (request.assetId.value == bookSha) CoreAssetHttpResponse(404) else coverClient.execute(request, uploadBody)
        }

        val report = session().use { coordinator.drainPendingTransfers(client, it, nowEpochMillis = 2_000) }

        assertEquals(1, report.succeeded)
        assertEquals(1, report.retryScheduled)
        assertEquals("PENDING_DOWNLOAD", database.aethon_syncQueries.selectAssetManifest(bookSha).executeAsOne().state)
        val book = database.local_booksQueries.findById(bookId).executeAsOne()
        assertArrayEquals(cover, File(requireNotNull(book.cover_path)).readBytes())
        assertEquals(false, path.exists())
    }

    @Test
    fun `background sync publishes a local file from before the upload queue existed`() = runTest {
        database.v4_syncQueries.upsertV4SyncState("server", "main", 1, 0, null, 0, 0, 0, 1, 1)
        val bytes = "existing local EPUB".toByteArray()
        val sha = sha256(bytes)
        val path = File(directory, "$sha.epub").apply { writeBytes(bytes) }
        database.local_booksQueries.insert(
            bookId = "epub:sha256:$sha", contentType = "EPUB", sha256 = sha,
            displayName = "Existing book", author = null, description = null, coverPath = null,
            coverAssetSha256 = null, coverAssetByteSize = null, coverAssetMimeType = null,
            privatePath = path.absolutePath, mimeType = "application/epub+zip", byteSize = bytes.size.toLong(),
            chapterCount = null, pageCount = null, importedAt = 1, updatedAt = 1,
        )
        val client = RecordingUploadClient(sha)

        val report = session().use { coordinator.drainPendingTransfers(client, it, nowEpochMillis = 2_000) }

        assertEquals(1, report.succeeded)
        assertArrayEquals(bytes, client.uploadedBytes)
        assertEquals(true, database.aethon_syncQueries.selectAssetManifest(sha).executeAsOne().remote_available)
    }

    @Test
    fun `reconnect republishes local assets that the current Core no longer has`() = runTest {
        database.v4_syncQueries.upsertV4SyncState("server", "main", 1, 0, null, 0, 0, 0, 1, 1)
        val bytes = "existing local publication".toByteArray()
        val coverBytes = "existing local cover".toByteArray()
        val sha = sha256(bytes)
        val coverSha = sha256(coverBytes)
        val path = File(directory, "publication.epub").apply { writeBytes(bytes) }
        val coverPath = File(directory, "cover.png").apply { writeBytes(coverBytes) }
        database.local_booksQueries.insert(
            bookId = "epub:sha256:$sha", contentType = "EPUB", sha256 = sha,
            displayName = "Existing book", author = null, description = null, coverPath = coverPath.absolutePath,
            coverAssetSha256 = coverSha, coverAssetByteSize = coverBytes.size.toLong(), coverAssetMimeType = "image/png",
            privatePath = path.absolutePath, mimeType = "application/epub+zip", byteSize = bytes.size.toLong(),
            chapterCount = null, pageCount = null, importedAt = 1, updatedAt = 1,
        )
        database.aethon_syncQueries.insertAssetManifest(
            sha256 = sha, contentType = "EPUB", byteSize = bytes.size.toLong(), mimeType = "application/epub+zip",
            localUri = path.absolutePath, remoteAvailable = true, state = "AVAILABLE", updatedAt = 1,
        )
        database.aethon_syncQueries.insertAssetManifest(
            sha256 = coverSha, contentType = "BOOK_COVER", byteSize = coverBytes.size.toLong(), mimeType = "image/png",
            localUri = coverPath.absolutePath, remoteAvailable = true, state = "AVAILABLE", updatedAt = 1,
        )
        val publicationClient = RecordingUploadClient(sha)
        val coverClient = RecordingUploadClient(coverSha)
        val client = object : CoreAssetHttpClient {
            override suspend fun execute(request: CoreAssetHttpRequest, uploadBody: CoreAssetUploadBody?) =
                (if (request.assetId.value == sha) publicationClient else coverClient).execute(request, uploadBody)
        }

        session().use { credentials ->
            assertEquals(2, coordinator.drainPendingTransfers(client, credentials, nowEpochMillis = 2_000).succeeded)
            assertArrayEquals(bytes, publicationClient.uploadedBytes)
            assertArrayEquals(coverBytes, coverClient.uploadedBytes)
            assertEquals(BookAssetDrainReport(0, 0, 0, 0), coordinator.drainPendingTransfers(client, credentials, nowEpochMillis = 3_000))
        }
    }

    @Test
    fun `background sync restores existing publications without a new book record`() = runTest {
        database.v4_syncQueries.upsertV4SyncState("server", "main", 1, 0, null, 0, 0, 0, 1, 1)
        val clients = mutableMapOf<String, PublicationDownloadClient>()
        val expectedFiles = listOf("EPUB" to "application/epub+zip", "PDF" to "application/pdf").map { (type, mime) ->
            val bytes = "existing $type publication".toByteArray()
            val sha = sha256(bytes)
            val extension = type.lowercase()
            val path = File(directory, "$sha.$extension")
            database.local_booksQueries.insert(
                bookId = "$extension:sha256:$sha", contentType = type, sha256 = sha,
                displayName = "Synced $type", author = null, description = null, coverPath = null,
                coverAssetSha256 = null, coverAssetByteSize = null, coverAssetMimeType = null,
                privatePath = path.absolutePath, mimeType = mime, byteSize = bytes.size.toLong(),
                chapterCount = null, pageCount = null, importedAt = 1, updatedAt = 1,
            )
            if (type == "PDF") {
                database.aethon_syncQueries.insertAssetManifest(
                    sha256 = sha, contentType = type, byteSize = bytes.size.toLong(), mimeType = mime,
                    localUri = path.absolutePath, remoteAvailable = true, state = "AVAILABLE", updatedAt = 1,
                )
            }
            clients[sha] = PublicationDownloadClient(sha, bytes)
            path to bytes
        }
        val client = object : CoreAssetHttpClient {
            override suspend fun execute(request: CoreAssetHttpRequest, uploadBody: CoreAssetUploadBody?) =
                clients.getValue(request.assetId.value).execute(request, uploadBody)
        }

        val report = session().use { coordinator.drainPendingTransfers(client, it, nowEpochMillis = 2_000) }

        assertEquals(BookAssetDrainReport(2, 2, 0, 0), report)
        expectedFiles.forEach { (path, bytes) -> assertArrayEquals(bytes, path.readBytes()) }
    }

    private fun insertPending(sha256: String, size: Long, localUri: String) {
        database.aethon_syncQueries.insertAssetManifest(
            sha256 = sha256,
            contentType = "EPUB",
            byteSize = size,
            mimeType = "application/epub+zip",
            localUri = localUri,
            remoteAvailable = false,
            state = "PENDING_UPLOAD",
            updatedAt = 1_000,
        )
    }

    private fun session() = CoreCredentialSession(
        origin = "https://127.0.0.1:4777",
        tlsCertSha256 = "b".repeat(64),
        pairingSessionId = "pairing",
        profileId = "main",
        tokenId = "token",
        scopes = listOf("books:global"),
        inactivityExpiresAtMs = Long.MAX_VALUE,
        serverId = "server",
        accessTokenUtf8 = "ephemeral-token".toByteArray(),
    )

    private class RecordingUploadClient(
        private val sha256: String,
    ) : CoreAssetHttpClient {
        var uploadedBytes = ByteArray(0)

        override suspend fun execute(
            request: CoreAssetHttpRequest,
            uploadBody: CoreAssetUploadBody?,
        ): CoreAssetHttpResponse = when (request.method) {
            CoreAssetMethod.HEAD -> CoreAssetHttpResponse(404)
            CoreAssetMethod.PUT -> {
                uploadedBytes = requireNotNull(uploadBody).openStream().use { it.readBytes() }
                CoreAssetHttpResponse(
                    statusCode = 201,
                    headers = mapOf(
                        "ETag" to "\"$sha256\"",
                        "X-Aethon-Asset-Sha256" to sha256,
                        "Accept-Ranges" to "bytes",
                    ),
                )
            }
            CoreAssetMethod.GET -> error("Upload test must not issue GET")
        }
    }

    private class PublicationDownloadClient(private val sha256: String, private val bytes: ByteArray) : CoreAssetHttpClient {
        override suspend fun execute(
            request: CoreAssetHttpRequest,
            uploadBody: CoreAssetUploadBody?,
        ): CoreAssetHttpResponse = when (request.method) {
            CoreAssetMethod.HEAD -> response(200, bytes.size.toLong())
            CoreAssetMethod.GET -> response(
                200,
                bytes.size.toLong(),
                InputStreamAssetResponseBody(ByteArrayInputStream(bytes)),
            )
            CoreAssetMethod.PUT -> error("Download test must not issue PUT")
        }

        private fun response(status: Int, size: Long, body: CoreAssetResponseBody? = null) = CoreAssetHttpResponse(
            status,
            mapOf(
                "Content-Length" to size.toString(),
                "ETag" to "\"$sha256\"",
                "X-Aethon-Asset-Sha256" to sha256,
                "Accept-Ranges" to "bytes",
            ),
            body,
        )
    }

    private object FailingClient : CoreAssetHttpClient {
        override suspend fun execute(
            request: CoreAssetHttpRequest,
            uploadBody: CoreAssetUploadBody?,
        ): CoreAssetHttpResponse = throw IOException("offline")
    }

    private fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256")
        .digest(bytes)
        .joinToString("") { "%02x".format(it) }
}
