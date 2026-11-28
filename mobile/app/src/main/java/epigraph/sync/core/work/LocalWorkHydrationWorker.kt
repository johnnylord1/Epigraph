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
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.SourceManager
import eu.kanade.tachiyomi.util.chapter.refreshChapterList
import eu.kanade.tachiyomi.util.chapter.syncChaptersWithSource
import epigraph.sync.core.suwayomi.EpigraphCoreSource
import epigraph.sync.v4.captureV4HydrationBaseline
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import yokai.data.DatabaseHandler
import yokai.domain.chapter.interactor.GetChapter
import yokai.domain.manga.MangaRepository
import yokai.domain.manga.interactor.UpdateManga
import yokai.util.koin.get

/** Hydrates synced favorites through their installed local extensions without waking V4 local edits. */
class LocalWorkHydrationWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        val database = get<DatabaseHandler>()
        val mangaRepository = get<MangaRepository>()
        val sourceManager = get<SourceManager>()
        val updateManga = get<UpdateManga>()
        val getChapter = get<GetChapter>()
        val cooldowns = applicationContext.getSharedPreferences(COOLDOWN_PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val rows = database.awaitList { mangasQueries.findFavorites() }
        val candidates = rows.asSequence()
            .filter { needsLocalHydration(it.initialized, it.thumbnail_url) }
            .filter { cooldowns.getLong(it._id.toString(), 0L) <= now }
            .map { HydrationCandidate(it._id, it.source) }
            .groupBy { it.sourceId }
        val sources = candidates.keys.associateWith {
            (sourceManager.get(it) as? CatalogueSource)?.takeUnless { source -> source is EpigraphCoreSource }
        }
        val eligible = candidates.filterKeys { sources[it] != null }
        val totalEligible = eligible.values.sumOf { it.size }
        val queues = eligible.entries.map { (sourceId, works) -> sourceId to ArrayDeque(works) }
        val selected = ArrayList<Pair<Long, HydrationCandidate>>(minOf(totalEligible, MAX_WORKS_PER_PASS))
        while (selected.size < MAX_WORKS_PER_PASS) {
            var added = false
            for ((sourceId, queue) in queues) {
                val next = queue.removeFirstOrNull() ?: continue
                selected += sourceId to next
                added = true
                if (selected.size >= MAX_WORKS_PER_PASS) break
            }
            if (!added) break
        }
        val batch = selected.groupBy({ it.first }, { it.second })
        val concurrency = Semaphore(MAX_CONCURRENT_SOURCES)
        return try {
            coroutineScope {
                batch.map { (sourceId, works) ->
                    async {
                        concurrency.withPermit {
                            val source = checkNotNull(sources[sourceId])
                            for ((index, candidate) in works.withIndex()) {
                                try {
                                    hydrate(candidate.id, source, mangaRepository, updateManga, getChapter)
                                    cooldowns.edit().remove(candidate.id.toString()).apply()
                                } catch (cancelled: CancellationException) {
                                    throw cancelled
                                } catch (failure: Exception) {
                                    cooldowns.edit().putLong(candidate.id.toString(), now + FAILURE_COOLDOWN_MILLIS).apply()
                                    Log.w(TAG, "Local work hydration failed for ${candidate.id}", failure)
                                }
                                if (index < works.lastIndex) delay(SOURCE_REQUEST_INTERVAL_MILLIS)
                            }
                        }
                    }
                }.awaitAll()
            }
            if (totalEligible > MAX_WORKS_PER_PASS) enqueueFollowUp(applicationContext)
            Result.success()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            Log.w(TAG, "Local work hydration pass deferred", failure)
            Result.retry()
        }
    }

    private suspend fun hydrate(
        mangaId: Long,
        source: CatalogueSource,
        mangas: MangaRepository,
        updateManga: UpdateManga,
        getChapter: GetChapter,
    ) = withContext(Dispatchers.IO) {
        val manga = mangas.getMangaById(mangaId) ?: return@withContext
        if (!needsLocalHydration(manga.initialized, manga.thumbnail_url)) return@withContext
        if (manga.source != source.id) return@withContext

        manga.memo = captureV4HydrationBaseline(
            memo = manga.memo,
            artist = manga.artist,
            author = manga.author,
            description = manga.description,
            genre = manga.genre,
            status = manga.status,
            thumbnailUrl = manga.thumbnail_url,
            initialized = manga.initialized,
        )
        val details = source.getMangaDetails(manga.copy())
        manga.author = details.author
        manga.artist = details.artist
        manga.description = details.description
        manga.genre = details.genre
        manga.status = details.status
        manga.thumbnail_url = details.thumbnail_url
        if (manga.title.isBlank()) manga.title = details.title
        manga.initialized = true
        // Hydration is source-local metadata, not a user edit. Keep the synced title and do not
        // mark a local V4 outbox edit from this update.
        updateManga.await(manga.toSourceDetailsUpdate().copy(title = manga.title, memo = manga.memo))

        if (getChapter.awaitAll(manga, false).isEmpty()) {
            val chapters = source.refreshChapterList(manga, getChapter)
            if (chapters.isNotEmpty()) syncChaptersWithSource(chapters, manga, source, getChapter = getChapter)
        }
    }

    companion object {
        private const val TAG = "EpigraphLocalHydration"
        private const val COOLDOWN_PREFS = "epigraph_local_work_hydration_v1"
        private const val UNIQUE_WORK = "epigraph-local-work-hydration-v1"
        private const val FAILURE_COOLDOWN_MILLIS = 6 * 60 * 60 * 1_000L
        private const val SOURCE_REQUEST_INTERVAL_MILLIS = 750L
        private const val MAX_CONCURRENT_SOURCES = 3
        private const val MAX_WORKS_PER_PASS = 80
        private const val FOLLOW_UP_DELAY_SECONDS = 30L
        private val CONSTRAINTS = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresBatteryNotLow(true)
            .build()

        fun request(context: Context) {
            val request = OneTimeWorkRequestBuilder<LocalWorkHydrationWorker>()
                .setConstraints(CONSTRAINTS)
                .addTag(TAG)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(UNIQUE_WORK, ExistingWorkPolicy.KEEP, request)
        }

        private fun enqueueFollowUp(context: Context) {
            val request = OneTimeWorkRequestBuilder<LocalWorkHydrationWorker>()
                .setConstraints(CONSTRAINTS)
                .setInitialDelay(FOLLOW_UP_DELAY_SECONDS, TimeUnit.SECONDS)
                .addTag(TAG)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(UNIQUE_WORK, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }
    }
}

internal fun needsLocalHydration(initialized: Boolean, thumbnailUrl: String?): Boolean =
    !initialized || thumbnailUrl.isNullOrBlank()

private data class HydrationCandidate(val id: Long, val sourceId: Long)
