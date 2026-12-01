package epigraph.sync.core.assets

import epigraph.books.local.BookCoverAssetInspector
import epigraph.books.local.BookCoverFormat
import epigraph.sync.core.credentials.CoreCredentialSession
import epigraph.sync.core.credentials.CoreCredentialStore
import epigraph.sync.core.protocol.EpigraphCoreWireProtocol
import epigraph.sync.core.session.CoreEndpointResolver
import epigraph.sync.core.session.CoreSessionTransportFactory
import epigraph.sync.v4.parseV4BookCoverMetadata
import eu.kanade.tachiyomi.BuildConfig
import java.io.File
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import tachiyomi.data.Aethon_asset_manifest
import yokai.data.DatabaseHandler

data class BookAssetDrainReport(
    val attempted: Int,
    val succeeded: Int,
    val retryScheduled: Int,
    val blocked: Int,
)

/** Coordinates immutable Book assets; Core HTTP and SQL remain behind narrow typed ports. */
class BookAssetCoordinator(
    private val database: DatabaseHandler,
    private val credentials: CoreCredentialStore,
    private val endpoints: CoreEndpointResolver,
    private val transports: CoreSessionTransportFactory,
    private val coverStorageDirectory: File,
    private val maxAssetBytes: Long = DEFAULT_MAX_ASSET_BYTES,
) {
    /** Prevents the reader and background lane from downloading the same publication concurrently. */
    private val publicationDownloadMutex = Mutex()
    private val manifestReconciliationMutex = Mutex()
    private var reconciledUploadPairing: Triple<String, String, String>? = null

    suspend fun hasPendingTransfers(): Boolean = database.await {
        aethon_syncQueries.pendingAssetUploadCount().executeAsOne() > 0 ||
            aethon_syncQueries.pendingBookCoverDownloadCount().executeAsOne() > 0 ||
            aethon_syncQueries.pendingBookPublicationDownloadCount().executeAsOne() > 0
    }

    suspend fun drainPendingTransfers(
        client: CoreAssetHttpClient,
        session: CoreCredentialSession,
        nowEpochMillis: Long,
    ): BookAssetDrainReport {
        reconcileV4Manifests(session, nowEpochMillis)
        val covers = drainPendingCoverDownloads(client, session, nowEpochMillis)
        val uploads = drainPendingUploads(client, session, nowEpochMillis)
        return covers + uploads + drainPendingPublicationDownloads(client, session, nowEpochMillis)
    }

    /** Repairs asset queues for books that already passed through the V4 metadata lane. */
    private suspend fun reconcileV4Manifests(session: CoreCredentialSession, now: Long) = manifestReconciliationMutex.withLock {
        val pairing = Triple(session.serverId, session.profileId, session.pairingSessionId)
        // Old manifests do not record which Core confirmed the upload. Check them once for
        // this pairing through the normal bounded upload queue and its HEAD-before-PUT check.
        val recheckUploads = reconciledUploadPairing != pairing
        val reconciled = database.await(inTransaction = true) {
            val state = v4_syncQueries.selectV4SyncState(session.serverId, session.profileId).executeAsOneOrNull()
            if (state?.initial_sync_completed != 1L) return@await false
            val assets = aethon_syncQueries
            for (book in local_booksQueries.findAll().executeAsList()) {
                val existingPublication = assets.selectAssetManifest(book.sha256).executeAsOneOrNull()
                val localPublication = File(book.private_path).takeIf { it.isFile }?.absolutePath
                val needsUpload = localPublication != null && needsLocalUpload(existingPublication, localPublication, recheckUploads)
                if (book.byte_size > 0 && (existingPublication == null || needsUpload)) {
                    assets.insertAssetManifest(
                        sha256 = book.sha256,
                        contentType = book.content_type,
                        byteSize = book.byte_size,
                        mimeType = book.mime_type,
                        localUri = localPublication,
                        remoteAvailable = localPublication == null,
                        state = if (localPublication == null) "PENDING_DOWNLOAD" else "PENDING_UPLOAD",
                        updatedAt = now,
                    )
                } else if (localPublication == null && existingPublication?.state == "AVAILABLE" &&
                    existingPublication.remote_available && existingPublication.byte_size > 0
                ) {
                    assets.updateAssetMaterialization(
                        localUri = null,
                        remoteAvailable = true,
                        state = "PENDING_DOWNLOAD",
                        updatedAt = now,
                        sha256 = existingPublication.sha256,
                        contentType = existingPublication.content_type,
                        byteSize = existingPublication.byte_size,
                        mimeType = existingPublication.mime_type,
                    )
                }
                val cover = parseV4BookCoverMetadata(
                    book.cover_asset_sha256, book.cover_asset_byte_size, book.cover_asset_mime_type,
                ) ?: continue
                val localCover = book.cover_path?.takeIf { File(it).isFile }
                val existingCover = assets.selectAssetManifest(cover.sha256).executeAsOneOrNull()
                if (localCover != null) {
                    if (needsLocalUpload(existingCover, localCover, recheckUploads)) {
                        assets.insertAssetManifest(
                            sha256 = cover.sha256,
                            contentType = "BOOK_COVER",
                            byteSize = cover.byteSize,
                            mimeType = cover.mimeType,
                            localUri = localCover,
                            remoteAvailable = false,
                            state = "PENDING_UPLOAD",
                            updatedAt = now,
                        )
                    }
                    continue
                }
                if (existingCover?.state == "PENDING_UPLOAD") continue
                val sharedCover = existingCover?.takeIf { it.state == "AVAILABLE" }
                    ?.local_uri?.takeIf { File(it).isFile }
                if (sharedCover != null) {
                    local_booksQueries.publishCoverPath(
                        coverPath = sharedCover,
                        bookId = book.book_id,
                        coverAssetSha256 = cover.sha256,
                        coverAssetByteSize = cover.byteSize,
                        coverAssetMimeType = cover.mimeType,
                    )
                    continue
                }
                if (existingCover == null || existingCover.state == "AVAILABLE") {
                    assets.insertAssetManifest(
                        sha256 = cover.sha256,
                        contentType = "BOOK_COVER",
                        byteSize = cover.byteSize,
                        mimeType = cover.mimeType,
                        localUri = null,
                        remoteAvailable = true,
                        state = "PENDING_DOWNLOAD",
                        updatedAt = now,
                    )
                }
                val links = assets.selectEntityAssets(book.book_id).executeAsList()
                if (links.none { it.role == "COVER" && it.sha256 == cover.sha256 }) {
                    assets.upsertIdentity(
                        entityId = book.book_id,
                        contentType = book.content_type,
                        localReference = book.book_id,
                        createdAt = book.imported_at,
                        updatedAt = book.updated_at,
                    )
                    assets.deleteEntityAssetsByRole(book.book_id, "COVER")
                    assets.linkEntityAsset(book.book_id, cover.sha256, "COVER", "", 0)
                }
            }
            true
        }
        if (reconciled) reconciledUploadPairing = pairing
    }

    private fun needsLocalUpload(manifest: Aethon_asset_manifest?, path: String, recheckUploads: Boolean): Boolean {
        if (manifest == null) return true
        return when (manifest.state) {
            "LOCAL_ONLY", "PENDING_DOWNLOAD" -> true
            "PENDING_UPLOAD" -> manifest.remote_available || manifest.local_uri != path
            else -> recheckUploads
        }
    }

    suspend fun drainPendingUploads(
        client: CoreAssetHttpClient,
        session: epigraph.sync.core.credentials.CoreCredentialSession,
        nowEpochMillis: Long,
        limit: Long = 4,
    ): BookAssetDrainReport {
        require(nowEpochMillis >= 0 && limit > 0)
        val pending = database.await {
            aethon_syncQueries.selectPendingAssetUploads(limit).executeAsList()
        }
        if (pending.isEmpty()) return BookAssetDrainReport(0, 0, 0, 0)

        var succeeded = 0
        var retry = 0
        var blocked = 0
        val materializer = CoreAssetFileMaterializer(client, maxAssetBytes)
        session.withAccessTokenString { token ->
            val assetSession = CoreAssetSession(
                bearerToken = token,
                clientVersion = BuildConfig.VERSION_NAME,
                protocolVersion = assetProtocolVersion(session),
            )
            for (row in pending) {
                val source = File(row.local_uri)
                if (!source.isFile) {
                    updateState(
                        sha256 = row.sha256,
                        contentType = row.content_type,
                        byteSize = row.byte_size,
                        mimeType = row.mime_type,
                        localUri = null,
                        remoteAvailable = false,
                        state = "ERROR",
                        nowEpochMillis = nowEpochMillis,
                    )
                    blocked += 1
                    continue
                }
                try {
                    materializer.upload(
                        assetId = CoreAssetId.parse(row.sha256),
                        scopeId = BOOK_SCOPE,
                        session = assetSession,
                        source = source,
                    )
                    updateState(
                        sha256 = row.sha256,
                        contentType = row.content_type,
                        byteSize = row.byte_size,
                        mimeType = row.mime_type,
                        localUri = source.absolutePath,
                        remoteAvailable = true,
                        state = "AVAILABLE",
                        nowEpochMillis = nowEpochMillis,
                    )
                    succeeded += 1
                } catch (failure: CoreAssetTransferException) {
                    if (failure.failure.isTransient()) {
                        retry += 1
                        break
                    }
                    updateState(
                        sha256 = row.sha256,
                        contentType = row.content_type,
                        byteSize = row.byte_size,
                        mimeType = row.mime_type,
                        localUri = source.absolutePath,
                        remoteAvailable = false,
                        state = "ERROR",
                        nowEpochMillis = nowEpochMillis,
                    )
                    blocked += 1
                }
            }
        }
        return BookAssetDrainReport(pending.size, succeeded, retry, blocked)
    }

    private suspend fun drainPendingCoverDownloads(
        client: CoreAssetHttpClient,
        session: epigraph.sync.core.credentials.CoreCredentialSession,
        nowEpochMillis: Long,
        limit: Long = 4,
    ): BookAssetDrainReport {
        val pending = database.await {
            aethon_syncQueries.selectPendingBookCoverDownloads(limit).executeAsList()
        }
        if (pending.isEmpty()) return BookAssetDrainReport(0, 0, 0, 0)

        var succeeded = 0
        var retry = 0
        var blocked = 0
        val materializer = CoreAssetFileMaterializer(client, BookCoverAssetInspector.MAX_COVER_ASSET_BYTES)
        session.withAccessTokenString { token ->
            val assetSession = CoreAssetSession(
                bearerToken = token,
                clientVersion = BuildConfig.VERSION_NAME,
                protocolVersion = assetProtocolVersion(session),
            )
            for (row in pending) {
                val extension = row.mime_type.coverFileExtensionOrNull()
                if (extension == null || row.byte_size !in 1..BookCoverAssetInspector.MAX_COVER_ASSET_BYTES) {
                    updateCoverDownloadState(row, nowEpochMillis, "ERROR")
                    blocked += 1
                    continue
                }
                val destination = File(coverStorageDirectory, "${row.sha256}.$extension")
                try {
                    val result = materializer.download(
                        assetId = CoreAssetId.parse(row.sha256),
                        expectedSize = row.byte_size,
                        scopeId = BOOK_SCOPE,
                        session = assetSession,
                        destination = destination,
                        validator = CoreAssetFileValidator { file ->
                            BookCoverFormat.matches(file, row.mime_type)
                        },
                    )
                    database.await(inTransaction = true) {
                        aethon_syncQueries.updateAssetDownloadState(
                            localUri = result.file.absolutePath,
                            state = "AVAILABLE",
                            updatedAt = nowEpochMillis,
                            sha256 = row.sha256,
                            contentType = row.content_type,
                            byteSize = row.byte_size,
                            mimeType = row.mime_type,
                        )
                        local_booksQueries.publishCoverPath(
                            coverPath = result.file.absolutePath,
                            bookId = row.book_id,
                            coverAssetSha256 = row.sha256,
                            coverAssetByteSize = row.byte_size,
                            coverAssetMimeType = row.mime_type,
                        )
                    }
                    succeeded += 1
                } catch (failure: CoreAssetTransferException) {
                    if (failure.failure == CoreAssetFailure.REMOTE_NOT_FOUND) {
                        updateCoverDownloadState(row, nowEpochMillis, "PENDING_DOWNLOAD")
                        retry += 1
                        continue
                    }
                    if (failure.failure.isTransient()) {
                        retry += 1
                        break
                    }
                    updateCoverDownloadState(row, nowEpochMillis, "ERROR")
                    blocked += 1
                }
            }
        }
        return BookAssetDrainReport(pending.size, succeeded, retry, blocked)
    }

    suspend fun drainPendingPublicationDownloads(
        client: CoreAssetHttpClient,
        session: epigraph.sync.core.credentials.CoreCredentialSession,
        nowEpochMillis: Long,
        limit: Long = 2,
    ): BookAssetDrainReport {
        require(nowEpochMillis >= 0 && limit > 0)
        val pending = database.await {
            aethon_syncQueries.selectPendingBookPublicationDownloads(limit).executeAsList()
        }
        if (pending.isEmpty()) return BookAssetDrainReport(0, 0, 0, 0)

        var succeeded = 0
        var retry = 0
        var blocked = 0
        val materializer = CoreAssetFileMaterializer(client, maxAssetBytes)
        session.withAccessTokenString { token ->
            val assetSession = CoreAssetSession(
                bearerToken = token,
                clientVersion = BuildConfig.VERSION_NAME,
                protocolVersion = assetProtocolVersion(session),
            )
            for (row in pending) {
                try {
                    publicationDownloadMutex.withLock {
                        val destination = File(row.private_path)
                        val publishedFile = materializer.download(
                            assetId = CoreAssetId.parse(row.sha256),
                            expectedSize = row.byte_size,
                            scopeId = BOOK_SCOPE,
                            session = assetSession,
                            destination = destination,
                        ).file
                        database.await {
                            aethon_syncQueries.updateAssetDownloadState(
                                localUri = publishedFile.absolutePath,
                                state = "AVAILABLE",
                                updatedAt = nowEpochMillis,
                                sha256 = row.sha256,
                                contentType = row.content_type,
                                byteSize = row.byte_size,
                                mimeType = row.mime_type,
                            )
                        }
                    }
                    succeeded += 1
                } catch (cancelled: kotlinx.coroutines.CancellationException) {
                    throw cancelled
                } catch (failure: CoreAssetTransferException) {
                    if (failure.failure == CoreAssetFailure.REMOTE_NOT_FOUND) {
                        updatePublicationDownloadState(row, nowEpochMillis, "PENDING_DOWNLOAD")
                        retry += 1
                        continue
                    }
                    if (failure.failure.isTransient()) {
                        retry += 1
                        break
                    }
                    updatePublicationDownloadState(row, nowEpochMillis, "ERROR")
                    blocked += 1
                }
            }
        }
        return BookAssetDrainReport(pending.size, succeeded, retry, blocked)
    }

    suspend fun ensurePublicationAvailable(bookId: String): File {
        require(bookId.isNotBlank())
        return publicationDownloadMutex.withLock {
            val book = database.await { local_booksQueries.findById(bookId).executeAsOneOrNull() }
                ?: error("Unknown local book")
            val destination = File(book.private_path)
            if (destination.isFile) return@withLock destination

            val manifest = database.await { aethon_syncQueries.selectAssetManifest(book.sha256).executeAsOneOrNull() }
                ?: error("The synchronized book has no asset manifest")
            check(manifest.remote_available) { "The book file has not reached Epigraph Core yet" }
            val credential = credentials.load() ?: error("Pair this device before downloading the book")
            credential.use { session ->
                check(BOOK_SCOPE in session.scopes) { "The paired session cannot access Books" }
                val endpoint = endpoints.resolve(session)
                val transport = transports.create(session, endpoint.origin)
                val materializer = CoreAssetFileMaterializer(transport.assets, maxAssetBytes)
                val result = session.withAccessTokenString { token ->
                    materializer.download(
                        assetId = CoreAssetId.parse(manifest.sha256),
                        expectedSize = manifest.byte_size,
                        scopeId = BOOK_SCOPE,
                        session = CoreAssetSession(
                            bearerToken = token,
                            clientVersion = BuildConfig.VERSION_NAME,
                            protocolVersion = assetProtocolVersion(session),
                        ),
                        destination = destination,
                    )
                }
                updateState(
                    sha256 = manifest.sha256,
                    contentType = manifest.content_type,
                    byteSize = manifest.byte_size,
                    mimeType = manifest.mime_type,
                    localUri = result.file.absolutePath,
                    remoteAvailable = true,
                    state = "AVAILABLE",
                    nowEpochMillis = System.currentTimeMillis(),
                )
                result.file
            }
        }
    }

    private suspend fun updateState(
        sha256: String,
        contentType: String,
        byteSize: Long,
        mimeType: String,
        localUri: String?,
        remoteAvailable: Boolean,
        state: String,
        nowEpochMillis: Long,
    ) {
        database.await {
            aethon_syncQueries.updateAssetMaterialization(
                localUri = localUri,
                remoteAvailable = remoteAvailable,
                state = state,
                updatedAt = nowEpochMillis,
                sha256 = sha256,
                contentType = contentType,
                byteSize = byteSize,
                mimeType = mimeType,
            )
        }
    }

    private suspend fun assetProtocolVersion(session: epigraph.sync.core.credentials.CoreCredentialSession): Int =
        database.await {
            val v4 = v4_syncQueries.selectV4SyncState(session.serverId, session.profileId).executeAsOneOrNull()
            if (v4?.initial_sync_completed == 1L) 4 else EpigraphCoreWireProtocol.CURRENT_VERSION
        }

    private suspend fun updateCoverDownloadState(
        row: tachiyomi.data.SelectPendingBookCoverDownloads,
        nowEpochMillis: Long,
        state: String,
    ) {
        database.await {
            aethon_syncQueries.updateAssetDownloadState(
                localUri = null,
                state = state,
                updatedAt = nowEpochMillis,
                sha256 = row.sha256,
                contentType = row.content_type,
                byteSize = row.byte_size,
                mimeType = row.mime_type,
            )
        }
    }

    private suspend fun updatePublicationDownloadState(
        row: tachiyomi.data.SelectPendingBookPublicationDownloads,
        nowEpochMillis: Long,
        state: String,
    ) {
        database.await {
            aethon_syncQueries.updateAssetDownloadState(
                localUri = null,
                state = state,
                updatedAt = nowEpochMillis,
                sha256 = row.sha256,
                contentType = row.content_type,
                byteSize = row.byte_size,
                mimeType = row.mime_type,
            )
        }
    }

    private fun CoreAssetFailure.isTransient(): Boolean = when (this) {
        CoreAssetFailure.NETWORK,
        CoreAssetFailure.UNAUTHORIZED,
        CoreAssetFailure.INCOMPATIBLE_CORE,
        -> true
        else -> false
    }

    private companion object {
        const val BOOK_SCOPE = "books:global"
        const val DEFAULT_MAX_ASSET_BYTES = 2L * 1024L * 1024L * 1024L
    }
}

private operator fun BookAssetDrainReport.plus(other: BookAssetDrainReport) = BookAssetDrainReport(
    attempted = attempted + other.attempted,
    succeeded = succeeded + other.succeeded,
    retryScheduled = retryScheduled + other.retryScheduled,
    blocked = blocked + other.blocked,
)

private fun String.coverFileExtensionOrNull(): String? = when (this) {
    BookCoverFormat.JPEG -> "jpg"
    BookCoverFormat.PNG -> "png"
    BookCoverFormat.WEBP -> "webp"
    else -> null
}
