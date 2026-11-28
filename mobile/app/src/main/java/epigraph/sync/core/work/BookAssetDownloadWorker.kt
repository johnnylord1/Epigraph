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
import epigraph.sync.core.assets.BookAssetCoordinator
import epigraph.sync.core.credentials.CoreCredentialStore
import epigraph.sync.core.session.CoreEndpointResolver
import epigraph.sync.core.session.CoreSessionTransportFactory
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
            try {
                val endpoint = get<CoreEndpointResolver>().resolve(session)
                val transport = get<CoreSessionTransportFactory>().create(session, endpoint.origin)
                val report = get<BookAssetCoordinator>().drainPendingTransfers(
                    transport.assets,
                    session,
                    System.currentTimeMillis(),
                )
                if (report.retryScheduled > 0) return@use Result.retry()
                if (get<BookAssetCoordinator>().hasPendingTransfers()) enqueueFollowUp(applicationContext)
                Result.success()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                Log.w(TAG, "Book asset download deferred", failure)
                Result.retry()
            }
        }
    }

    companion object {
        private const val TAG = "EpigraphBookAssets"
        private const val BOOKS_SCOPE = "books:global"
        private const val UNIQUE_WORK = "epigraph-book-asset-download-v1"
        private const val FOLLOW_UP_WORK = "epigraph-book-asset-download-follow-up-v1"
        private val CONSTRAINTS = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresBatteryNotLow(true)
            .build()

        fun request(context: Context) = enqueue(context, UNIQUE_WORK, 0, ExistingWorkPolicy.KEEP)

        private fun enqueueFollowUp(context: Context) =
            enqueue(context, FOLLOW_UP_WORK, FOLLOW_UP_DELAY_SECONDS, ExistingWorkPolicy.REPLACE)

        private fun enqueue(context: Context, name: String, delaySeconds: Long, policy: ExistingWorkPolicy) {
            val request = OneTimeWorkRequestBuilder<BookAssetDownloadWorker>()
                .setConstraints(CONSTRAINTS)
                .setInitialDelay(delaySeconds, TimeUnit.SECONDS)
                .addTag(TAG)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(name, policy, request)
        }

        private const val FOLLOW_UP_DELAY_SECONDS = 15L
    }
}
