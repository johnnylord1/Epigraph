package epigraph.sync.core.work

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import epigraph.sync.core.assets.BookAssetCoordinator
import epigraph.sync.core.credentials.CoreCredentialStore
import epigraph.sync.core.session.CoreEndpointResolver
import epigraph.sync.core.session.CoreSessionTransportFactory
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import yokai.util.koin.get

/** Transfers pending book publications and covers away from the V4 fast state lane. */
class BookAssetDownloadWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        if (get<CoreSyncPause>().paused.value) return Result.success()
        val credential = get<CoreCredentialStore>().load() ?: return Result.success()
        return credential.use { session ->
            if (BOOKS_SCOPE !in session.scopes) return@use Result.success()
            if (!BookAssetWorkPolicy.matchesPairing(
                    requestedServerId = inputData.getString(INPUT_SERVER_ID),
                    requestedProfileId = inputData.getString(INPUT_PROFILE_ID),
                    activeServerId = session.serverId,
                    activeProfileId = session.profileId,
                )
            ) return@use Result.success()
            try {
                val endpoint = get<CoreEndpointResolver>().resolve(session)
                val transport = get<CoreSessionTransportFactory>().create(session, endpoint.origin)
                val report = get<BookAssetCoordinator>().drainPendingTransfers(
                    transport.assets,
                    session,
                    System.currentTimeMillis(),
                )
                if (report.retryScheduled > 0) {
                    return@use if (BookAssetWorkPolicy.shouldRetry(runAttemptCount)) Result.retry() else Result.success()
                }
                if (get<BookAssetCoordinator>().hasPendingTransfers()) {
                    enqueueFollowUp(applicationContext, session.serverId, session.profileId)
                }
                Result.success()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                Log.w(TAG, "Book asset download deferred", failure)
                if (BookAssetWorkPolicy.shouldRetry(runAttemptCount)) Result.retry() else Result.success()
            }
        }
    }

    companion object {
        private const val TAG = "EpigraphBookAssets"
        private const val BOOKS_SCOPE = "books:global"
        private const val UNIQUE_WORK_PREFIX = "epigraph-book-asset-download-v1-"
        private const val INPUT_SERVER_ID = "server_id"
        private const val INPUT_PROFILE_ID = "profile_id"
        private val CONSTRAINTS = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresBatteryNotLow(true)
            .build()

        fun request(context: Context, serverId: String, profileId: String) {
            require(serverId.isNotBlank() && profileId.isNotBlank())
            val identity = "$serverId\u0000$profileId".toByteArray()
            val suffix = MessageDigest.getInstance("SHA-256").digest(identity)
                .joinToString("") { "%02x".format(it) }
            val request = OneTimeWorkRequestBuilder<BookAssetDownloadWorker>()
                .setConstraints(CONSTRAINTS)
                .setInputData(workDataOf(INPUT_SERVER_ID to serverId, INPUT_PROFILE_ID to profileId))
                .addTag(TAG)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(UNIQUE_WORK_PREFIX + suffix, ExistingWorkPolicy.KEEP, request)
        }

        private fun enqueueFollowUp(context: Context, serverId: String, profileId: String) {
            val identity = "$serverId\u0000$profileId".toByteArray()
            val suffix = MessageDigest.getInstance("SHA-256").digest(identity)
                .joinToString("") { "%02x".format(it) }
            val request = OneTimeWorkRequestBuilder<BookAssetDownloadWorker>()
                .setConstraints(CONSTRAINTS)
                .setInitialDelay(FOLLOW_UP_DELAY_SECONDS, TimeUnit.SECONDS)
                .setInputData(workDataOf(INPUT_SERVER_ID to serverId, INPUT_PROFILE_ID to profileId))
                .addTag(TAG)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(UNIQUE_WORK_PREFIX + suffix, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }

        private const val FOLLOW_UP_DELAY_SECONDS = 15L
    }
}
