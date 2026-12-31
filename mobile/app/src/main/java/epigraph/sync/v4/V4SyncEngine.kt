package epigraph.sync.v4

import co.touchlab.kermit.Logger
import epigraph.sync.core.http.CoreHttpResult
import epigraph.sync.core.protocol.CoreErrorEnvelope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.min

sealed interface V4SyncRunResult {
    data class Synced(
        val serverSeq: Long,
        val uploadedCount: Int,
        val appliedCount: Int,
        val pendingOutboxCount: Long,
        val wasNoOpReconnect: Boolean,
    ) : V4SyncRunResult

    data class Failed(
        val reason: String,
        val statusCode: Int? = null,
        val retryable: Boolean = true,
    ) : V4SyncRunResult
}

/** Unlocked library reads a local-edit pass may make before it reads under the lock. */
private const val MAX_UNLOCKED_LOCAL_READS = 3

/** How often a whole-library read checks for a newer edit. */
private const val EDIT_WATCH_MILLIS = 100L

/** How long a realtime delta waits for the next queued delta before its batch is applied. */
private const val REALTIME_COALESCE_WINDOW_MILLIS = 150L

/** Upper bound on deltas applied under one lock hold. */
private const val REALTIME_MAX_BATCH = 500

private sealed interface LocalPassStep {
    /** The unlocked read raced a locked section or a local edit, so it must be redone. */
    object Retry : LocalPassStep

    class Done(val result: V4SyncRunResult) : LocalPassStep
}

/** Outcome of streaming a snapshot, possibly across several pages. */
private sealed interface SnapshotStream {
    /** [head] is the first page: its `serverSeq` and `minReplayableSeq` are the watermark. */
    class Streamed(
        val head: V4SnapshotResponse,
        val etag: String?,
        val appliedCount: Int,
    ) : SnapshotStream

    class Failed(val failure: V4SyncRunResult.Failed) : SnapshotStream
}

/**
 * Unified Sync V4 orchestrator for Android (Fast State Lane).
 *
 * Guarantees:
 * - Single [syncMutex] serializes bulk sync, incremental catch-up, outbox drain, and live SSE
 *   application so concurrent workers can never race or interleave.
 * - Never drops an outbox batch on transient errors; isolates per-item rejections cleanly.
 * - Empty reconnects execute in 1 lightweight HTTP call (< 200 ms) with 0 internet downloads
 *   and 0 main-thread UI inflation.
 */
internal class V4SyncEngine(
    private val serverId: String,
    private val profileId: String,
    private val deviceId: String,
    private val store: SqlDelightV4SyncStore,
    private val http: V4CoreHttpClient,
    private val sse: V4SseClient,
    private val bridge: V4DomainBridge,
    private val json: Json = V4CoreHttpClient.DEFAULT_JSON,
    private val domainProgress: V4SyncDomainProgress = MemoryV4SyncDomainProgress(),
    /** Monotonic counter bumped by each local edit; a baseline update skips its write if this changes mid-apply. */
    private val localEditGeneration: () -> Long = { 0L },
) {
    private val logger = Logger.withTag("EpigraphSyncV4")
    private val syncMutex = Mutex()

    /** Advances each time a locked section ends. An unlocked read that sees a change here may be stale. */
    private val lockEpoch = AtomicLong(0L)

    private suspend fun <T> locked(block: suspend () -> T): T = syncMutex.withLock {
        try {
            block()
        } finally {
            lockEpoch.incrementAndGet()
        }
    }

    private fun msSince(startNs: Long): Long = (System.nanoTime() - startNs) / 1_000_000L
    @Volatile private var requestedPolicy = V4SyncDomainPolicy()
    @Volatile private var domainPolicy = requestedPolicy.withCoreFeatures()

    fun useDomainPolicy(policy: V4SyncDomainPolicy) {
        requestedPolicy = policy
        domainPolicy = policy.withCoreFeatures()
    }

    /** An older Core rejects or misreads fragment keys, so they wait until it answers that it knows them. */
    private fun V4SyncDomainPolicy.withCoreFeatures() = copy(
        fragmentIdentity = http.coreKeepsFragmentIdentity ||
            V4SyncDomainPolicy.FRAGMENT_IDENTITY in domainProgress.load(serverId, profileId).orEmpty(),
    )

    private fun enabled(items: List<V4OutgoingItem>): List<V4OutgoingItem> {
        val policy = domainPolicy
        if (items.all { policy.allows(it.domain, it.entityType, it.entityKey, it.payload) }) return items
        return items.filter { policy.allows(it.domain, it.entityType, it.entityKey, it.payload) }
    }

    private fun enabled(records: List<V4WireRecord>, policy: V4SyncDomainPolicy = domainPolicy) = records.filter {
        policy.allows(it.domain, it.entityType, it.entityKey, it.payload)
    }

    private fun pruneDisabledDomains() {
        val completed = domainProgress.load(serverId, profileId) ?: return
        val pruned = completed intersect domainPolicy.enabledKeys
        if (pruned != completed) {
            domainProgress.save(serverId, profileId, pruned)
        }
    }

    fun clearDomainProgress() {
        domainProgress.clear(serverId)
    }

    private fun buildClock(state: V4SyncCursorState): V4HlcClock = V4HlcClock(
        deviceId = deviceId,
        initialLastTsMs = state.hlcLastTsMs,
        initialLastCounter = state.hlcLastCounter,
        initialClockOffsetMs = state.clockOffsetMs,
    )

    private fun persistClock(state: V4SyncCursorState, clock: V4HlcClock): V4SyncCursorState {
        if (invalidated.get()) return state
        val (ts, counter, offset) = clock.snapshotState()
        val updated = state.copy(
            hlcLastTsMs = ts,
            hlcLastCounter = counter,
            clockOffsetMs = offset,
        )
        store.saveState(updated)
        return updated
    }

    /**
     * Runs one full synchronization cycle:
     * - First pairing exports legacy local state via gzipped `POST /v4/sync/bulk`.
     * - After `410 GONE`, only queued intents are uploaded before loading the recovery snapshot.
     * - Normal reconnect: drains pending `v4_outbox` via `POST /v4/deltas`, then pulls paginated
     *   `GET /v4/changes?sinceSeq=...`.
     */
    private val invalidated = AtomicBoolean(false)

    /** Marks this engine as stale so it will not write state or outbox updates after handover/cleanup. */
    fun invalidate() {
        invalidated.set(true)
    }

    /**
     * Invalidates this engine and waits for any pass already holding [syncMutex] to finish, so no
     * write of the stale pass can land after the caller moves or clears its rows.
     */
    suspend fun invalidateAndAwaitIdle() {
        invalidated.set(true)
        syncMutex.withLock { }
    }

    suspend fun syncOnce(accessToken: String): V4SyncRunResult = locked {
        if (invalidated.get()) {
            return@locked V4SyncRunResult.Failed(reason = "Engine invalidated", retryable = false)
        }
        var state = store.loadState(serverId, profileId)
        val previousSeq = state.serverSeq
        val clock = buildClock(state)

        // 1. Always negotiate/check capabilities & calibrate server clock first on initial sync.
        if (!state.initialSyncCompleted) {
            return@locked runFullMergeLocked(accessToken, state, clock)
        }
        val phaseStartNs = System.nanoTime()
        val catchup = bootstrapReenabledDomainsLocked(accessToken, state, clock)
        if (catchup is V4SyncRunResult.Failed) return@locked catchup
        val bootstrapMs = (System.nanoTime() - phaseStartNs) / 1_000_000

        // 2. Drain pending local outbox deltas.
        val drainStartNs = System.nanoTime()
        val uploadResult = drainOutboxLocked(accessToken, state)
        if (uploadResult is V4SyncRunResult.Failed) {
            persistClock(state, clock)
            return@locked uploadResult
        }
        var uploadedCount = (uploadResult as V4SyncRunResult.Synced).uploadedCount
        val drainMs = (System.nanoTime() - drainStartNs) / 1_000_000

        // 3. Pull paginated remote changes since our cursor.
        val changesStartNs = System.nanoTime()
        var appliedCount = 0
        var cursor = state.serverSeq
        var minReplayable = state.minReplayableSeq
        val changeApplySession = bridge.remoteApplySession(serverId, profileId)

        while (true) {
            when (val res = http.changes(accessToken, sinceSeq = cursor, limit = CHANGES_PAGE_SIZE)) {
                is CoreHttpResult.Success -> {
                    val page = res.value
                    minReplayable = page.minReplayableSeq
                    if (page.changes.isNotEmpty()) {
                        page.changes.forEach { clock.observe(it.hlc) }
                        // The Core can merge other devices' state into a record attributed to us.
                        val applicable = enabled(page.changes)
                        if (applicable.isNotEmpty()) {
                            applyRemoteRecordsWithBaseline(applicable, changeApplySession)
                            uploadedCount += answerFurtherLocked(accessToken, state, applicable, clock)
                        }
                        appliedCount += applicable.size
                    }
                    cursor = maxOf(cursor, page.nextSeq)
                    if (!page.hasMore) {
                        cursor = maxOf(cursor, page.serverSeq)
                        break
                    }
                }
                is CoreHttpResult.Failure -> {
                    if (res.statusCode == 410) {
                        // The local library can still contain records deleted during the gap.
                        return@locked runFullMergeLocked(accessToken, state, clock)
                    }
                    persistClock(state, clock)
                    return@locked V4SyncRunResult.Failed(
                        reason = res.errorEnvelope?.error?.message ?: "HTTP ${res.statusCode}",
                        statusCode = res.statusCode,
                        retryable = res.statusCode >= 500 || res.statusCode == 429,
                    )
                }
            }
        }

        val changesMs = (System.nanoTime() - changesStartNs) / 1_000_000
        if (invalidated.get()) {
            return@locked V4SyncRunResult.Failed(reason = "Engine invalidated", retryable = false)
        }
        val tailStartNs = System.nanoTime()
        state = persistClock(
            state.copy(serverSeq = cursor, minReplayableSeq = minReplayable),
            clock,
        )
        if (state.serverSeq > previousSeq) {
            pruneDisabledDomains()
        }
        // The answers above can be the first to say that this Core, now updated, keeps URL fragments.
        val late = bootstrapReenabledDomainsLocked(accessToken, state, clock)
        if (late is V4SyncRunResult.Failed) return@locked late
        state = persistClock(state, clock)
        val tailMs = (System.nanoTime() - tailStartNs) / 1_000_000
        // A full baseline scan is only needed when none exists yet. Applies keep it current after that.
        val baselineStartNs = System.nanoTime()
        val hasDigests = store.hasDigests(serverId, profileId)
        if (!hasDigests) refreshBaselineLocked(0L)
        logger.i {
            "v4 syncOnce tail: persist+prune ${tailMs} ms, hasDigests=$hasDigests " +
                "baseline ${(System.nanoTime() - baselineStartNs) / 1_000_000} ms"
        }
        val pendingStartNs = System.nanoTime()
        val pending = store.countPendingOutbox(serverId, profileId, domainPolicy)
        logger.i {
            "v4 syncOnce phases: bootstrap ${bootstrapMs} ms, drain ${drainMs} ms, " +
                "changes ${changesMs} ms, pendingCount ${(System.nanoTime() - pendingStartNs) / 1_000_000} ms, " +
                "uploaded=$uploadedCount applied=$appliedCount"
        }
        V4SyncRunResult.Synced(
            serverSeq = state.serverSeq,
            uploadedCount = uploadedCount,
            appliedCount = appliedCount,
            pendingOutboxCount = pending,
            wasNoOpReconnect = uploadedCount == 0 && appliedCount == 0 && pending == 0L,
        )
    }

    /**
     * Publishes local edits made offline or via legacy domain routers by exporting local state
     * with fresh HLC clocks and merging into Core, then draining outbox + pulling remote deltas.
     * Only invoked when local edits actually happened; idle reconnects stay on [syncOnce].
     */
    suspend fun syncWithLocalEdits(
        accessToken: String,
        plan: () -> V4LocalPlan = { V4LocalPlan(localEditGeneration(), scope = null) },
    ): V4SyncRunResult {
        // Bootstrap of newly enabled domains and first-sync handling run under the lock, before any read.
        val early = locked<V4SyncRunResult?> {
            if (invalidated.get()) {
                return@locked V4SyncRunResult.Failed(reason = "Engine invalidated", retryable = false)
            }
            val state = store.loadState(serverId, profileId)
            if (!state.initialSyncCompleted) {
                return@locked runFullMergeLocked(accessToken, state, buildClock(state))
            }
            val clock = buildClock(state)
            val catchup = bootstrapReenabledDomainsLocked(accessToken, state, clock)
            if (catchup is V4SyncRunResult.Failed) return@locked catchup
            persistClock(state, clock)
            null
        }
        if (early != null) return early

        // The library read runs outside the lock. A read is kept only when no locked section ran and no
        // local edit was recorded while it ran; otherwise it is redone. After the unlocked attempts the
        // read runs under the lock, so a busy device still converges.
        var attempt = 0
        while (true) {
            attempt++
            val unlocked = attempt <= MAX_UNLOCKED_LOCAL_READS
            val epochBefore = lockEpoch.get()
            // The plan's generation is read before its scope. Every mark at or below that generation is already
            // in the library, so the read covers it. A mark recorded later is left pending by the commit.
            val planNow = plan()
            val preRead = if (unlocked) readUnlocked(planNow) ?: continue else null
            val step = locked<LocalPassStep> {
                if (invalidated.get()) {
                    return@locked LocalPassStep.Done(V4SyncRunResult.Failed(reason = "Engine invalidated", retryable = false))
                }
                if (preRead != null && (lockEpoch.get() != epochBefore || localEditGeneration() != planNow.generation)) {
                    return@locked LocalPassStep.Retry
                }
                val read = preRead ?: bridge.readLocalScoped(serverId, profileId, planNow.scope)
                LocalPassStep.Done(commitLocalPassLocked(accessToken, read))
            }
            when (step) {
                LocalPassStep.Retry -> continue
                is LocalPassStep.Done -> return step.result
            }
        }
    }

    /**
     * Reads what [plan] covers without holding the lock. A whole-library read takes seconds, so an edit made
     * meanwhile stops it instead of waiting for it, and the caller plans again: null means that happened.
     */
    private suspend fun readUnlocked(plan: V4LocalPlan): V4LocalRead? {
        if (plan.scope != null) return bridge.readLocalScoped(serverId, profileId, plan.scope)
        return coroutineScope {
            val read = async { bridge.readLocalScoped(serverId, profileId, scope = null) }
            val watch = launch {
                while (localEditGeneration() == plan.generation) delay(EDIT_WATCH_MILLIS)
                read.cancel()
            }
            try {
                read.await()
            } catch (stopped: CancellationException) {
                currentCoroutineContext().ensureActive()
                logger.i { "library read stopped for a newer edit" }
                null
            } finally {
                watch.cancel()
            }
        }
    }

    /** Stamps and uploads [read], then drains the outbox and pulls remote changes. Runs under [syncMutex]. */
    private suspend fun commitLocalPassLocked(accessToken: String, read: V4LocalRead): V4SyncRunResult {
        var state = store.loadState(serverId, profileId)
        val previousSeq = state.serverSeq
        val clock = buildClock(state)

        // Upload only items whose digest differs from the recorded baseline, so offline progress
        // across all domains converges without re-sending unchanged state with fresh clocks.
        var mark = System.nanoTime()
        // Stamps the read state (retractions and tombstones are written here, under the lock).
        // Digests come from the same state that is exported, so an edit between read and commit cannot
        // make the upload diff disagree with the outgoing items.
        val pass = read.commit(clock)
        val exportMs = msSince(mark)
        mark = System.nanoTime()
        // A scoped commit reads the stored digests it covers in its own transaction. Otherwise the whole
        // profile baseline is loaded here, under the lock.
        val stored = pass.stored ?: store.loadDigests(serverId, profileId)
        val loadMs = msSince(mark)
        val outgoingAll = pass.outgoing
        val current = pass.digests
            .filter { domainPolicy.allows(it.key.domain, it.key.entityType, it.key.entityKey, null) }
        val exported = enabled(outgoingAll)
            .associateBy { V4DigestKey(it.domain, it.entityType, it.entityKey) }
        // A partial stored map only holds the scope's rows, and vanishedKeys reads live rows only.
        val vanished = vanishedKeys(stored, current)
        // Comic relation retractions already enqueue and mark their tombstones during export.
        val tombstones = vanished.filter { !store.isEntityMapTombstoned(serverId, profileId, it) }
        // Without any recorded digests, existing remote state must not be outranked: use the baseline clock.
        // This is a whole-table check, so it holds for a scoped pass too.
        val baselineMode = !store.hasDigests(serverId, profileId)
        val outgoing = buildList {
            for (item in current) {
                if (stored[item.key]?.digest == item.digest) continue
                val stamped = exported[item.key] ?: continue
                add(if (baselineMode) stamped.copy(hlc = stamped.hlc.copy(tsMs = 1L, counter = 0L)) else stamped)
            }
            for (key in tombstones) {
                add(
                    V4OutgoingItem(
                        domain = key.domain,
                        entityType = key.entityType,
                        entityKey = key.entityKey,
                        deleted = true,
                        hlc = if (baselineMode) V4Hlc(tsMs = 1L, counter = 0L, deviceId = deviceId) else clock.next(),
                    ),
                )
            }
        }
        mark = System.nanoTime()
        var uploadedCount = 0
        val chunks = outgoing.chunked(BULK_CHUNK_SIZE)
        for ((index, chunk) in chunks.withIndex()) {
            val isFinal = index == chunks.lastIndex
            when (val bulkRes = http.syncBulk(accessToken, chunk, finalBatch = isFinal)) {
                is CoreHttpResult.Success -> {
                    // The cursor stays at its pre-upload value. Another device can commit a record while this
                    // pass reads or uploads, and that record's seq is below our upload's seq, so advancing
                    // the cursor here would skip it. Our own echoes are harmless to re-apply.
                    uploadedCount += bulkRes.value.acceptedCount + bulkRes.value.mergedCount
                }
                is CoreHttpResult.Failure -> {
                    persistClock(state, clock)
                    return V4SyncRunResult.Failed(
                        reason = bulkRes.errorEnvelope?.error?.message ?: "HTTP ${bulkRes.statusCode}",
                        statusCode = bulkRes.statusCode,
                        retryable = bulkRes.statusCode >= 500 || bulkRes.statusCode == 429,
                    )
                }
            }
        }
        val uploadMs = msSince(mark)
        mark = System.nanoTime()
        // Digests advance only after every chunk is accepted; a failed pass re-uploads its changes.
        store.saveDigests(serverId, profileId, nextDigestRows(stored, current, vanished))
        val saveMs = msSince(mark)
        mark = System.nanoTime()

        val outboxRes = drainOutboxLocked(accessToken, state)
        if (outboxRes is V4SyncRunResult.Failed) {
            persistClock(state, clock)
            return outboxRes
        }
        uploadedCount += (outboxRes as V4SyncRunResult.Synced).uploadedCount
        val drainMs = msSince(mark)
        mark = System.nanoTime()

        var appliedCount = 0
        var cursor = state.serverSeq
        var minReplayable = state.minReplayableSeq
        val changeApplySession = bridge.remoteApplySession(serverId, profileId)
        while (true) {
            when (val res = http.changes(accessToken, sinceSeq = cursor, limit = CHANGES_PAGE_SIZE)) {
                is CoreHttpResult.Success -> {
                    val page = res.value
                    minReplayable = page.minReplayableSeq
                    if (page.changes.isNotEmpty()) {
                        page.changes.forEach { clock.observe(it.hlc) }
                        val applicable = enabled(page.changes)
                        if (applicable.isNotEmpty()) {
                            applyRemoteRecordsWithBaseline(applicable, changeApplySession)
                            uploadedCount += answerFurtherLocked(accessToken, state, applicable, clock)
                        }
                        appliedCount += applicable.size
                    }
                    cursor = maxOf(cursor, page.nextSeq)
                    if (!page.hasMore) {
                        cursor = maxOf(cursor, page.serverSeq)
                        break
                    }
                }
                is CoreHttpResult.Failure -> {
                    if (res.statusCode == 410) {
                        return runFullMergeLocked(accessToken, state, clock)
                    }
                    persistClock(state, clock)
                    return V4SyncRunResult.Failed(
                        reason = res.errorEnvelope?.error?.message ?: "HTTP ${res.statusCode}",
                        statusCode = res.statusCode,
                        retryable = res.statusCode >= 500 || res.statusCode == 429,
                    )
                }
            }
        }

        if (invalidated.get()) {
            return V4SyncRunResult.Failed(reason = "Engine invalidated", retryable = false)
        }
        state = persistClock(
            state.copy(serverSeq = cursor, minReplayableSeq = minReplayable),
            clock,
        )
        if (state.serverSeq > previousSeq) {
            pruneDisabledDomains()
        }
        // No full baseline scan here: the digests above plus the per-apply updates already cover this pass.
        val pullMs = msSince(mark)
        logger.i {
            "local-edit pass: load ${loadMs} ms, digest+export ${exportMs} ms, upload ${uploadMs} ms, " +
                "saveDigests ${saveMs} ms, drain ${drainMs} ms, changes pull ${pullMs} ms; " +
                "uploaded $uploadedCount, outgoing ${outgoing.size}, applied $appliedCount"
        }
        return V4SyncRunResult.Synced(
            serverSeq = state.serverSeq,
            uploadedCount = uploadedCount,
            appliedCount = appliedCount,
            pendingOutboxCount = store.countPendingOutbox(serverId, profileId, domainPolicy),
            wasNoOpReconnect = false,
        )
    }

    /**
     * Rebuilds the digest baseline from the current local state, but only while no local edit has
     * happened since [expectedGeneration], both before and after the digests are built.
     */
    suspend fun refreshBaseline(expectedGeneration: Long) {
        locked { refreshBaselineLocked(expectedGeneration) }
    }

    /** Seeds [v4_sync_digest] from an already-computed [V4ExportPass] without re-scanning the DB. */
    private suspend fun seedExportedBaselineLocked(
        exportPass: V4ExportPass?,
        expectedGeneration: Long,
    ): Boolean {
        if (invalidated.get() || localEditGeneration() != expectedGeneration) return false
        if (exportPass == null || exportPass.digests.isEmpty()) return true
        val rows = exportPass.digests
            .filter { domainPolicy.allows(it.key.domain, it.key.entityType, it.key.entityKey, null) }
            .associate { it.key to V4StoredDigest(it.digest, it.deleted) }
        if (rows.isNotEmpty()) store.saveDigests(serverId, profileId, rows)
        return true
    }

    /** Returns false when a local edit (or invalidation) refused the refresh, so nothing was written. */
    private suspend fun refreshBaselineLocked(expectedGeneration: Long): Boolean {
        if (invalidated.get() || localEditGeneration() != expectedGeneration) return false
        val stored = store.loadDigests(serverId, profileId)
        val current = bridge.digestSnapshot(serverId, profileId)
            .filter { domainPolicy.allows(it.key.domain, it.key.entityType, it.key.entityKey, null) }
        if (invalidated.get() || localEditGeneration() != expectedGeneration) return false
        store.saveDigests(serverId, profileId, nextDigestRows(stored, current, vanishedKeys(stored, current)))
        return true
    }

    /**
     * Applies remote records and keeps the digest baseline current for the entities they touch.
     * Their digests are read before and after the apply, and only the entries the apply changed are
     * written. An entity with an unpushed local edit keeps its older digest, so the next pass still
     * uploads it, and remote state is never sent back with a fresh clock. A local edit that starts
     * during the apply skips the write, which leaves those keys stale until the next pass.
     */
    private suspend fun applyRemoteRecordsWithBaseline(
        records: List<V4WireRecord>,
        applySession: V4RemoteApplySession? = null,
    ) {
        val generation = localEditGeneration()
        val beforeStart = System.nanoTime()
        val directCandidates = applySession?.directDigestCandidates(records).orEmpty()
        val before = affectedDigests(records.filterNot {
            V4DigestKey(it.domain, it.entityType, it.entityKey) in directCandidates
        })
        val applyStart = System.nanoTime()
        val directlyDigested = if (applySession == null) {
            bridge.applyRemoteRecords(serverId, profileId, records)
            emptyList()
        } else {
            applySession.apply(records)
        }
        val afterStart = System.nanoTime()
        val directKeys = directlyDigested.mapTo(HashSet(directlyDigested.size)) { it.key }
        val after = (affectedDigests(records.filterNot {
            V4DigestKey(it.domain, it.entityType, it.entityKey) in directKeys
        }).values + directlyDigested).associateBy { it.key }
        var rowCount = 0
        if (!invalidated.get() && localEditGeneration() == generation) {
            val rows = HashMap<V4DigestKey, V4StoredDigest>()
            for ((key, item) in after) {
                val prior = before[key]
                if (prior == null || prior.digest != item.digest || prior.deleted != item.deleted) {
                    rows[key] = V4StoredDigest(item.digest, item.deleted)
                }
            }
            for (key in before.keys) {
                if (key !in after) rows[key] = V4StoredDigest(digest = "", deleted = true)
            }
            if (rows.isNotEmpty()) store.saveDigests(serverId, profileId, rows)
            rowCount = rows.size
        }
        val applyMs = (afterStart - applyStart) / 1_000_000L
        val baselineMs = msSince(beforeStart) - applyMs
        logger.i {
            "remote apply: ${records.size} records, apply ${applyMs} ms, " +
                "baseline-update ${baselineMs} ms, direct-digests=${directlyDigested.size}, digest-rows=$rowCount"
        }
    }

    /**
     * Applies records without updating the digest baseline. Used by the first sync, which builds the
     * whole baseline once at the end instead of digesting every touched entity on every chunk.
     */
    private suspend fun applyRemoteRecordsOnly(records: List<V4WireRecord>) {
        bridge.applyRemoteRecords(serverId, profileId, records)
    }

    /** Digests of the entities [records] can touch, limited to enabled domains. */
    private suspend fun affectedDigests(records: List<V4WireRecord>): Map<V4DigestKey, V4DigestedItem> =
        bridge.digestAffected(serverId, profileId, records)
            .filter { domainPolicy.allows(it.key.domain, it.key.entityType, it.key.entityKey, null) }
            .associateBy { it.key }

    /**
     * Recorded live keys (in enabled domains) that are absent from [current]. A comic that left the
     * library takes its chapters, history, folders and tracking out of the export too, but only the
     * comic was removed: its reading state stays on the Core for when it comes back.
     */
    private fun vanishedKeys(
        stored: Map<V4DigestKey, V4StoredDigest>,
        current: List<V4DigestedItem>,
    ): Set<V4DigestKey> {
        val present = current.mapTo(HashSet()) { it.key }
        return stored.filter { (key, row) ->
            !row.deleted && key !in present &&
                domainPolicy.allows(key.domain, key.entityType, key.entityKey, null) &&
                key.comicParent()?.let { it in present } != false
        }.keys
    }

    private fun V4DigestKey.comicParent(): V4DigestKey? = when (entityType) {
        "comic.history" -> copy(entityType = "comic.work")
        "comic.chapter", "comic.category_assignment", "comic.tracking" ->
            copy(entityType = "comic.work", entityKey = entityKey.substringBeforeLast('|'))
        else -> null
    }

    /**
     * Rows to upsert so the baseline records [current] plus [vanished] tombstones. Only rows that
     * differ from [stored] are returned: rewriting every unchanged digest would cost a full-table
     * write (over 100k rows on a large library) on every pass. Rows for disabled domains stay.
     */
    private fun nextDigestRows(
        stored: Map<V4DigestKey, V4StoredDigest>,
        current: List<V4DigestedItem>,
        vanished: Set<V4DigestKey>,
    ): Map<V4DigestKey, V4StoredDigest> {
        val rows = HashMap<V4DigestKey, V4StoredDigest>()
        for (item in current) {
            val next = V4StoredDigest(item.digest, item.deleted)
            if (stored[item.key] != next) rows[item.key] = next
        }
        for (key in vanished) rows[key] = V4StoredDigest(digest = "", deleted = true)
        return rows
    }

    /**
     * Runs the persistent realtime SSE stream until cancelled or disconnected.
     */
    suspend fun runRealtimeStream(
        accessToken: String,
        policy: V4SyncDomainPolicy = domainPolicy,
        onBookWorkApplied: (() -> Unit)? = null,
    ) {
        useDomainPolicy(policy)
        val state = store.loadState(serverId, profileId)
        if (!state.initialSyncCompleted) {
            syncOnce(accessToken).requireSuccess()
            onBookWorkApplied?.invoke()
        }
        val currentSeq = store.loadState(serverId, profileId).serverSeq
        coroutineScope {
            // The SSE reader only queues messages, in arrival order. One consumer applies them, so deltas
            // that arrived together become one locked batch instead of one lock and one digest pass each.
            val inbox = Channel<V4SseMessage>(Channel.UNLIMITED)
            val consumer = launch { consumeRealtime(accessToken, inbox, onBookWorkApplied) }
            try {
                sse.stream(accessToken, sinceSeq = currentSeq) { msg ->
                    if (invalidated.get()) throw IOException("Engine invalidated")
                    if (inbox.trySend(msg).isFailure) throw IOException("Realtime consumer stopped")
                }
            } finally {
                inbox.close()
            }
            consumer.join()
        }
    }

    /**
     * Applies queued realtime messages in order. Consecutive deltas are gathered by [collectDeltaBatch]
     * and applied by [applyRealtimeDeltas]; any other message flushes the batch first.
     */
    private suspend fun consumeRealtime(
        accessToken: String,
        inbox: Channel<V4SseMessage>,
        onBookWorkApplied: (() -> Unit)?,
    ) {
        var pending: V4SseMessage? = null
        while (true) {
            val msg = pending ?: inbox.receiveCatching().getOrNull() ?: return
            pending = null
            when (msg) {
                is V4SseMessage.Delta -> {
                    val batch = collectDeltaBatch(inbox, msg)
                    pending = batch.next
                    if (applyRealtimeDeltas(accessToken, batch.records)) onBookWorkApplied?.invoke()
                }
                is V4SseMessage.BulkCommitted,
                is V4SseMessage.CatchupRequired,
                -> {
                    syncOnce(accessToken).requireSuccess()
                    onBookWorkApplied?.invoke()
                }
                is V4SseMessage.ReplayExpired -> {
                    locked {
                        if (invalidated.get()) throw IOException("Engine invalidated")
                        val cur = store.loadState(serverId, profileId)
                        runFullMergeLocked(accessToken, cur, buildClock(cur)).requireSuccess()
                    }
                    onBookWorkApplied?.invoke()
                }
                is V4SseMessage.Hello,
                is V4SseMessage.Clock,
                -> Unit
            }
        }
    }

    private class DeltaBatch(val records: List<V4WireRecord>, val next: V4SseMessage?)

    /**
     * Gathers [first] and the deltas already queued behind it. When the queue runs dry, waits up to
     * [REALTIME_COALESCE_WINDOW_MILLIS] for more, capped at [REALTIME_MAX_BATCH] records so one lock
     * hold stays bounded. The first non-delta message is returned as [DeltaBatch.next], not dropped.
     */
    private suspend fun collectDeltaBatch(inbox: Channel<V4SseMessage>, first: V4SseMessage.Delta): DeltaBatch {
        val records = ArrayList<V4WireRecord>()
        records += first.record
        val deadline = System.nanoTime() + REALTIME_COALESCE_WINDOW_MILLIS * 1_000_000L
        while (records.size < REALTIME_MAX_BATCH) {
            val queued = inbox.tryReceive().getOrNull()
            val msg = queued ?: run {
                val remainingMs = (deadline - System.nanoTime()) / 1_000_000L
                if (remainingMs <= 0L) return DeltaBatch(records, null)
                withTimeoutOrNull(remainingMs) { inbox.receiveCatching().getOrNull() }
            } ?: return DeltaBatch(records, null)
            if (msg is V4SseMessage.Delta) records += msg.record else return DeltaBatch(records, msg)
        }
        return DeltaBatch(records, null)
    }

    /**
     * Applies a batch of realtime deltas under one lock. Records at or below the cursor are skipped, so
     * the cursor only moves forward; it is persisted once, at the highest applied sequence.
     */
    private suspend fun applyRealtimeDeltas(accessToken: String, records: List<V4WireRecord>) = locked {
        if (invalidated.get()) throw IOException("Engine invalidated")
        val cur = store.loadState(serverId, profileId)
        val clock = buildClock(cur)
        var seq = cur.serverSeq
        val accepted = ArrayList<V4WireRecord>(records.size)
        for (record in records) {
            if (record.serverSeq <= seq) continue
            clock.observe(record.hlc)
            accepted += record
            seq = record.serverSeq
        }
        if (accepted.isEmpty()) return@locked false
        val applicable = enabled(accepted)
        if (applicable.isNotEmpty()) {
            applyRemoteRecordsWithBaseline(applicable)
            answerFurtherLocked(accessToken, cur, applicable, clock)
        }
        persistClock(cur.copy(serverSeq = seq), clock)
        pruneDisabledDomains()
        applicable.any { it.domain == "books" && it.entityType == "book.work" && !it.deleted }
    }

    private fun V4SyncRunResult.requireSuccess() {
        if (this is V4SyncRunResult.Failed) throw IOException(reason)
    }

    /** Reconcile newly enabled domains from their baseline plus the current Core snapshot. */
    private suspend fun bootstrapReenabledDomainsLocked(
        accessToken: String,
        state: V4SyncCursorState,
        clock: V4HlcClock,
    ): V4SyncRunResult? {
        domainPolicy = requestedPolicy.withCoreFeatures()
        // Older installs have no domain ledger. Their active domains were included in the
        // already-completed initial sync, so seed those keys without replaying them. Works identified
        // by a URL fragment were not: those versions could not tell them apart.
        val completed = domainProgress.load(serverId, profileId)
            ?: (domainPolicy.enabledKeys - V4SyncDomainPolicy.FRAGMENT_IDENTITY).also {
                domainProgress.save(serverId, profileId, it)
            }
        val newlyEnabled = domainPolicy.enabledKeys - completed
        if (newlyEnabled.isEmpty()) return null
        val catchupPolicy = domainPolicy.only(newlyEnabled)
        val generation = localEditGeneration()
        val baseline = bridge.exportLocalSnapshot(serverId, profileId, clock)
            .filter { catchupPolicy.allows(it.domain, it.entityType, it.entityKey, it.payload) }
            .map { it.copy(hlc = it.hlc.copy(tsMs = 1L, counter = 0L)) }
        val chunks = baseline.chunked(BULK_CHUNK_SIZE)
        for ((index, chunk) in chunks.withIndex()) {
            when (val result = http.syncBulk(accessToken, chunk, finalBatch = index == chunks.lastIndex)) {
                is CoreHttpResult.Success -> if (result.value.rejected.isNotEmpty()) {
                    return V4SyncRunResult.Failed("Core rejected ${result.value.rejected.size} records during domain bootstrap", retryable = false)
                }
                is CoreHttpResult.Failure -> return V4SyncRunResult.Failed(
                    result.errorEnvelope?.error?.message ?: "HTTP ${result.statusCode}",
                    result.statusCode,
                    result.statusCode >= 500 || result.statusCode == 429,
                )
            }
        }
        val capabilities = when (val capRes = http.capabilities(accessToken)) {
            is CoreHttpResult.Success -> capRes.value
            is CoreHttpResult.Failure -> return V4SyncRunResult.Failed(
                reason = capRes.errorEnvelope?.error?.message ?: "HTTP ${capRes.statusCode}",
                statusCode = capRes.statusCode,
                retryable = capRes.statusCode >= 500 || capRes.statusCode == 429,
            )
        }
        var appliedCount = 0
        val streamed = when (val s = streamSnapshotPages(
            accessToken = accessToken,
            pageLimit = snapshotPageLimit(capabilities),
            missingReason = "Core returned no domain bootstrap snapshot",
            onPage = { pageRecords ->
                val records = enabled(pageRecords, catchupPolicy)
                records.forEach { clock.observe(it.hlc) }
                if (records.isNotEmpty()) {
                    applyRemoteRecordsWithBaseline(records)
                    appliedCount += records.size
                }
            },
        )) {
            is SnapshotStream.Failed -> return s.failure
            is SnapshotStream.Streamed -> s
        }
        // Keep the cursor unchanged here. The normal changes pass must still cover mutations in
        // already-enabled domains that occurred while the scoped snapshot was being fetched.
        domainProgress.save(serverId, profileId, completed + domainPolicy.enabledKeys)
        if (!store.hasDigests(serverId, profileId)) {
            refreshBaselineLocked(0L)
        } else if (localEditGeneration() == generation) {
            recordCaughtUpDigests(catchupPolicy)
        }
        return null
    }

    /**
     * Both sides now hold the caught-up items, so the next pass must not send them again with a fresh
     * clock. A key that already has a digest keeps it: a different one is an edit still to be sent.
     */
    private suspend fun recordCaughtUpDigests(catchupPolicy: V4SyncDomainPolicy) {
        val stored = store.loadDigests(serverId, profileId)
        val rows = bridge.digestSnapshot(serverId, profileId)
            .filter { it.key !in stored && catchupPolicy.allows(it.key.domain, it.key.entityType, it.key.entityKey, null) }
            .associate { it.key to V4StoredDigest(it.digest, it.deleted) }
        store.saveDigests(serverId, profileId, rows)
    }

    private suspend fun runFullMergeLocked(
        accessToken: String,
        initialState: V4SyncCursorState,
        clock: V4HlcClock,
    ): V4SyncRunResult {
        val capabilities = when (val capRes = http.capabilities(accessToken)) {
            is CoreHttpResult.Success -> {
                clock.calibrateServerTime(capRes.value.serverTimeMs)
                domainPolicy = requestedPolicy.withCoreFeatures()
                capRes.value
            }
            is CoreHttpResult.Failure -> {
                return V4SyncRunResult.Failed(
                    reason = capRes.errorEnvelope?.error?.message ?: "HTTP ${capRes.statusCode}",
                    statusCode = capRes.statusCode,
                    retryable = capRes.statusCode >= 500 || capRes.statusCode == 429,
                )
            }
        }

        // An empty Core is seeded below without a download. Any other first sync compares before it sends.
        val pageLimit = snapshotPageLimit(capabilities)
        if (!initialState.initialSyncCompleted && capabilities.serverSeq > 0L && pageLimit != null) {
            mergeByDifferenceLocked(accessToken, initialState, clock, pageLimit)?.let { return it }
        }

        // Captured before the export: a local edit made during the merge must keep its baseline gap.
        val mergeGeneration = localEditGeneration()
        val nothingQueued = store.countPendingOutbox(serverId, profileId, domainPolicy) == 0L
        // A conditional upload into an empty profile verifies the only applied
        // records are already in our local database. Avoid sending them back.
        var seededThrough = capabilities.serverSeq.takeIf {
            capabilities.supportsConditionalBulk && it == 0L && !initialState.initialSyncCompleted && nothingQueued
        }
        var uploadedCount = 0
        // Receipts are "clean" when every uploaded record was a new write and the sequence advanced
        // exactly by the accepted count. Only then can the Core's extra records be fetched alone.
        var cleanUpload = true
        var receiptHead = capabilities.serverSeq

        suspend fun upload(chunk: List<V4OutgoingItem>, final: Boolean): V4SyncRunResult.Failed? {
            // A legacy row has no edit clock. Stage it below V4 edits and tombstones.
            // On recovery the outbox carries the actual local edits made since pairing.
            val baseline = chunk.map { it.copy(hlc = it.hlc.copy(tsMs = 1L, counter = 0L)) }
            var reply = http.syncBulk(accessToken, baseline, seededThrough, final)
            if (seededThrough != null && reply is CoreHttpResult.Failure && reply.statusCode == 409) {
                seededThrough = null
                reply = http.syncBulk(accessToken, baseline, finalBatch = final)
            }
            when (val bulkRes = reply) {
                is CoreHttpResult.Success -> {
                    val summary = bulkRes.value
                    if (summary.rejected.isNotEmpty()) {
                        return V4SyncRunResult.Failed(
                            reason = "Core rejected ${summary.rejected.size} records from the local snapshot",
                            retryable = false,
                        )
                    }
                    uploadedCount += summary.acceptedCount + summary.mergedCount
                    if (summary.acceptedCount != baseline.size || summary.mergedCount != 0 ||
                        summary.noopCount != 0 || summary.deduplicatedCount != 0 ||
                        summary.serverSeq != receiptHead + summary.acceptedCount
                    ) {
                        cleanUpload = false
                    }
                    receiptHead = summary.serverSeq
                    seededThrough = summary.serverSeq.takeIf {
                        seededThrough != null && summary.acceptedCount == baseline.size &&
                            summary.mergedCount == 0 && summary.noopCount == 0
                    }
                    return null
                }
                is CoreHttpResult.Failure -> return V4SyncRunResult.Failed(
                    reason = bulkRes.errorEnvelope?.error?.message ?: "HTTP ${bulkRes.statusCode}",
                    statusCode = bulkRes.statusCode,
                    retryable = bulkRes.statusCode >= 500 || bulkRes.statusCode == 429,
                )
            }
        }

        val exportStart = System.nanoTime()
        // An empty Core gets the works ahead of the chapters, which take most of the time to read and send.
        // The last one goes with the chapters: only a final batch tells the Core that the library is complete.
        val shelf = if (seededThrough != null) enabled(bridge.shelfDrafts().stamp(clock)).dropLast(1) else emptyList()
        // Then the chapters of the works read last, so those can be opened while the rest is on its way.
        var recent = emptyList<V4OutgoingItem>()
        var shelfFailure: V4SyncRunResult.Failed? = null
        val exportPass = if (initialState.initialSyncCompleted) {
            null
        } else {
            coroutineScope {
                // The database serves one reader at a time, so the short read goes before the whole library.
                val reading = async { if (shelf.isEmpty()) emptyList() else enabled(bridge.recentDrafts().stamp(clock)) }
                val exporting = async {
                    reading.join()
                    bridge.exportAndDigest(serverId, profileId, clock)
                }
                if (shelf.isNotEmpty()) {
                    shelfFailure = upload(shelf, final = false)
                    logger.i { "v4 first upload: ${shelf.size} works and folders ahead in ${msSince(exportStart)} ms" }
                }
                recent = reading.await()
                if (shelfFailure == null && recent.isNotEmpty()) {
                    shelfFailure = upload(recent, final = false)
                    logger.i { "v4 first upload: ${recent.size} records of the last read works in ${msSince(exportStart)} ms" }
                }
                if (shelfFailure != null) exporting.cancel()
                if (shelfFailure == null) exporting.await() else null
            }
        }
        shelfFailure?.let {
            persistClock(initialState, clock)
            return it
        }
        val exportMs = msSince(exportStart)
        val localItems = if (exportPass == null) emptyList() else enabled(exportPass.outgoing)
        if (localItems.isEmpty()) cleanUpload = false
        if (localItems.isEmpty() || localItems.distinctBy { it.digestKey }.size != localItems.size) seededThrough = null
        // A work edited since is refused below with the rest of a stale baseline, so what went ahead is current.
        val sentAhead = (shelf + recent).mapTo(HashSet()) { it.digestKey }
        val remaining = if (sentAhead.isEmpty()) localItems else localItems.filter { it.digestKey !in sentAhead }
        val bulkStart = System.nanoTime()
        // The Core puts each part of a first upload in place as it arrives, so smaller ones keep it busy.
        val chunkSize = if (sentAhead.isEmpty()) BULK_CHUNK_SIZE else FIRST_UPLOAD_CHUNK_SIZE
        val chunkCount = (remaining.size + chunkSize - 1) / chunkSize
        for (index in 0 until chunkCount) {
            val start = index * chunkSize
            // A view avoids chunked() copying references to every record into a second full snapshot.
            val chunk = remaining.subList(start, minOf(start + chunkSize, remaining.size))
            upload(chunk, final = index == chunkCount - 1)?.let {
                persistClock(initialState, clock)
                return it
            }
        }
        val bulkUploadMs = (System.nanoTime() - bulkStart) / 1_000_000
        logger.i {
            "v4 full merge upload: export ${exportMs} ms, bulk ${bulkUploadMs} ms, " +
                "records=${localItems.size}, chunks=$chunkCount"
        }

        // Drain any outbox entries queued while offline before pulling authoritative merged state.
        val outboxRes = drainOutboxLocked(accessToken, initialState)
        if (outboxRes is V4SyncRunResult.Failed) {
            persistClock(initialState, clock)
            return outboxRes
        }
        outboxRes as V4SyncRunResult.Synced
        uploadedCount += outboxRes.uploadedCount
        val pending = store.countPendingOutbox(serverId, profileId, domainPolicy)
        val seededTo = seededThrough
        if (seededTo != null && outboxRes.uploadedCount == 0 && pending == 0L) {
            // The baseline goes first: if it is refused, the flag stays unset and the merge is redone.
            if (!seedExportedBaselineLocked(exportPass, mergeGeneration)) return staleBaselineFailure()
            val state = persistClock(
                initialState.copy(
                    serverSeq = seededTo,
                    minReplayableSeq = capabilities.minReplayableSeq,
                    initialSyncCompleted = true,
                ),
                clock,
            )
            domainProgress.save(serverId, profileId, domainPolicy.enabledKeys)
            return V4SyncRunResult.Synced(state.serverSeq, uploadedCount, 0, pending, false)
        }

        // Clean receipts and nothing left to drain: the phone's records are already on the Core in
        // the expected order, so only the Core's other records need to come down.
        if (cleanUpload && outboxRes.uploadedCount == 0 && pending == 0L) {
            val uploadedKeys = localItems.mapTo(HashSet(localItems.size)) {
                V4DigestKey(it.domain, it.entityType, it.entityKey)
            }
            // Receipts cover (preHead, receiptHead]; the cursor moves to the receipt head, so later
            // Core writes are still pulled by the next changes pass.
            when (val gather = applyChangesExcept(accessToken, uploadedKeys, preHead = capabilities.serverSeq, clock = clock)) {
                is ChangeGather.Gathered -> {
                    if (!seedExportedBaselineLocked(exportPass, mergeGeneration)) return staleBaselineFailure()
                    val state = persistClock(
                        initialState.copy(
                            serverSeq = receiptHead,
                            minReplayableSeq = gather.minReplayableSeq,
                            initialSyncCompleted = true,
                        ),
                        clock,
                    )
                    domainProgress.save(serverId, profileId, domainPolicy.enabledKeys)
                    return V4SyncRunResult.Synced(
                        serverSeq = state.serverSeq,
                        uploadedCount = uploadedCount,
                        appliedCount = gather.appliedCount,
                        pendingOutboxCount = store.countPendingOutbox(serverId, profileId, domainPolicy),
                        wasNoOpReconnect = false,
                    )
                }
                // The feed ends before the pre-upload head (a Core rewind): the snapshot path decides.
                is ChangeGather.Replayed -> Unit
                is ChangeGather.Failed -> {
                    persistClock(initialState, clock)
                    return gather.failure
                }
            }
        }

        // Seed exported digests before streaming so each page's applyRemoteRecordsWithBaseline
        // only updates the entities touched by that page, without a full-library re-scan at the end.
        if (!seedExportedBaselineLocked(exportPass, mergeGeneration)) return staleBaselineFailure()
        // A write receipt gives the Core's latest sequence, but only applying its snapshot
        // advances the local cursor. After a Core rewind, that cursor can also move backwards.
        var appliedSnapshotCount = 0
        val applySession = bridge.remoteApplySession(serverId, profileId)
        val snapshotStart = System.nanoTime()
        val streamed = when (val s = streamSnapshotPages(
            accessToken = accessToken,
            pageLimit = snapshotPageLimit(capabilities),
            missingReason = "Core returned no recovery snapshot",
            onPage = { pageRecords ->
                pageRecords.forEach { clock.observe(it.hlc) }
                val applicable = enabled(pageRecords)
                if (applicable.isNotEmpty()) {
                    applyRemoteRecordsWithBaseline(applicable, applySession)
                    appliedSnapshotCount += applicable.size
                }
            },
        )) {
            is SnapshotStream.Failed -> {
                persistClock(initialState, clock)
                return s.failure
            }
            is SnapshotStream.Streamed -> s
        }

        if (invalidated.get() || localEditGeneration() != mergeGeneration) return staleBaselineFailure()
        logger.i {
            "v4 full merge snapshot: fetch+apply ${(System.nanoTime() - snapshotStart) / 1_000_000} ms, " +
                "records=${streamed.appliedCount}, applied=$appliedSnapshotCount"
        }
        val state = persistClock(
            initialState.copy(
                serverSeq = streamed.head.serverSeq,
                minReplayableSeq = streamed.head.minReplayableSeq,
                lastSnapshotEtag = streamed.etag,
                initialSyncCompleted = true,
            ),
            clock,
        )
        domainProgress.save(serverId, profileId, domainPolicy.enabledKeys)
        return V4SyncRunResult.Synced(
            serverSeq = state.serverSeq,
            uploadedCount = uploadedCount,
            appliedCount = appliedSnapshotCount,
            pendingOutboxCount = store.countPendingOutbox(serverId, profileId, domainPolicy),
            wasNoOpReconnect = false,
        )
    }

    /**
     * First sync with a Core that already holds records. The snapshot comes down while the local library is
     * read, and each side then gets only what it lacks:
     * - a record this device does not have is applied page by page, so an empty phone fills as pages arrive;
     * - a record both sides hold equally is neither sent, nor downloaded again, nor rewritten;
     * - what only this device has, and what differs, goes up. The Core merges it, and the merged result is
     *   what is applied here, so the furthest reading position wins as in any other sync.
     *
     * The digests of applied records are written along the way or once at the end. A merge that stops
     * halfway is redone from the start, and what it already applied then compares as equal.
     *
     * Returns null when the Core no longer replays the merged results; the caller then takes the whole
     * snapshot after the upload.
     */
    private suspend fun mergeByDifferenceLocked(
        accessToken: String,
        initialState: V4SyncCursorState,
        clock: V4HlcClock,
        pageLimit: Long,
    ): V4SyncRunResult? = coroutineScope {
        // Captured before the export: a local edit made during the merge must keep its baseline gap.
        val mergeGeneration = localEditGeneration()
        val mergeStart = System.nanoTime()
        fun failed(failure: V4SyncRunResult.Failed): V4SyncRunResult.Failed {
            persistClock(initialState, clock)
            return failure
        }

        val exporting = async { bridge.exportAndDigest(serverId, profileId, clock) }
        var applySession = bridge.remoteApplySession(serverId, profileId)
        val undigested = ArrayList<V4WireRecord>()
        val equal = HashSet<V4DigestKey>()
        val differing = LinkedHashMap<V4DigestKey, V4WireRecord>()
        var localDigests: Map<V4DigestKey, String>? = null
        var appliedCount = 0
        // The works come first in the snapshot, so this is when a new device shows its library.
        var firstShownMs = -1L

        suspend fun splitAgainstLocal(records: List<V4WireRecord>): List<V4WireRecord> {
            val local = localDigests ?: exporting.await().digests.filterNot { it.deleted }
                .associateTo(HashMap()) { it.key to it.digest }.also { localDigests = it }
            if (local.isEmpty()) return records
            val same = records.mapParallel { record -> local[record.digestKey]?.let { it == record.digestIfApplied() } }
            val missing = ArrayList<V4WireRecord>()
            records.forEachIndexed { index, record ->
                val key = record.digestKey
                when (same[index]) {
                    null -> missing += record
                    true -> { equal += key; differing.remove(key) }
                    false -> { differing[key] = record; equal.remove(key) }
                }
            }
            return missing
        }

        suspend fun applyHere(records: List<V4WireRecord>) {
            if (records.isEmpty()) return
            applySession.directDigestCandidates(records)
            val digested = applySession.apply(records)
            if (!invalidated.get() && localEditGeneration() == mergeGeneration && digested.isNotEmpty()) {
                store.saveDigests(serverId, profileId, digested.associate { it.key to V4StoredDigest(it.digest, it.deleted) })
            }
            val digestedKeys = digested.mapTo(HashSet(digested.size)) { it.key }
            records.filterTo(undigested) { it.digestKey !in digestedKeys }
            appliedCount += records.size
            if (firstShownMs < 0L) firstShownMs = msSince(mergeStart)
        }

        val streamed = when (val s = streamSnapshotPages(
            accessToken = accessToken,
            pageLimit = pageLimit,
            missingReason = "Core returned no first-sync snapshot",
            // The works come first, so a short first page puts them on screen before the chapters.
            firstPageLimit = minOf(pageLimit, FIRST_PAGE_ITEMS),
            onPage = { page ->
                page.maxOfOrNull { it.hlc }?.let(clock::observe)
                applyHere(splitAgainstLocal(enabled(page)))
            },
        )) {
            is SnapshotStream.Failed -> {
                exporting.cancel()
                return@coroutineScope failed(s.failure)
            }
            is SnapshotStream.Streamed -> s
        }
        val exportPass = exporting.await()
        val pulledMs = msSince(mergeStart)

        // What the Core lacks goes first and alone: its receipts are then all new writes in one unbroken
        // run, which the cursor can step over instead of downloading them back.
        val toSend = enabled(exportPass.outgoing).filter { it.digestKey !in equal }
        val (contested, onlyHere) = toSend.partition { it.digestKey in differing }
        var cursor = streamed.head.serverSeq
        var unbroken = true
        var uploadedCount = 0
        val chunks = onlyHere.chunked(BULK_CHUNK_SIZE) + contested.chunked(BULK_CHUNK_SIZE)
        chunks.forEachIndexed { index, chunk ->
            // A legacy row has no edit clock. Stage it below V4 edits and tombstones.
            val baseline = chunk.map { it.copy(hlc = it.hlc.copy(tsMs = 1L, counter = 0L)) }
            when (val reply = http.syncBulk(accessToken, baseline, finalBatch = index == chunks.lastIndex)) {
                is CoreHttpResult.Success -> {
                    val summary = reply.value
                    if (summary.rejected.isNotEmpty()) {
                        return@coroutineScope failed(
                            V4SyncRunResult.Failed(
                                reason = "Core rejected ${summary.rejected.size} records from the local snapshot",
                                retryable = false,
                            ),
                        )
                    }
                    uploadedCount += summary.acceptedCount + summary.mergedCount
                    unbroken = unbroken && chunk.first().digestKey !in differing &&
                        summary.acceptedCount == chunk.size && summary.serverSeq == cursor + chunk.size
                    if (unbroken) cursor = summary.serverSeq
                }
                is CoreHttpResult.Failure -> return@coroutineScope failed(
                    V4SyncRunResult.Failed(
                        reason = reply.errorEnvelope?.error?.message ?: "HTTP ${reply.statusCode}",
                        statusCode = reply.statusCode,
                        retryable = reply.statusCode >= 500 || reply.statusCode == 429,
                    ),
                )
            }
        }
        val drained = when (val outbox = drainOutboxLocked(accessToken, initialState)) {
            is V4SyncRunResult.Failed -> return@coroutineScope failed(outbox)
            is V4SyncRunResult.Synced -> outbox.uploadedCount
        }
        uploadedCount += drained

        // The merged results of what differed, and anything written meanwhile.
        var minReplayable = streamed.head.minReplayableSeq
        var hasMore = contested.isNotEmpty() || drained > 0 || !unbroken
        while (hasMore) {
            when (val res = http.changes(accessToken, sinceSeq = cursor, limit = CHANGES_PAGE_SIZE)) {
                is CoreHttpResult.Success -> {
                    val page = res.value
                    page.changes.forEach { clock.observe(it.hlc) }
                    // Newer than the snapshot, so it replaces the snapshot's version of the same record.
                    splitAgainstLocal(enabled(page.changes)).forEach { differing[it.digestKey] = it }
                    minReplayable = page.minReplayableSeq
                    hasMore = page.hasMore && page.nextSeq > cursor
                    cursor = maxOf(cursor, page.nextSeq)
                }
                is CoreHttpResult.Failure -> {
                    if (res.statusCode == 410) return@coroutineScope null
                    return@coroutineScope failed(
                        V4SyncRunResult.Failed(
                            reason = res.errorEnvelope?.error?.message ?: "HTTP ${res.statusCode}",
                            statusCode = res.statusCode,
                            retryable = res.statusCode >= 500 || res.statusCode == 429,
                        ),
                    )
                }
            }
        }

        if (!seedExportedBaselineLocked(exportPass, mergeGeneration)) return@coroutineScope staleBaselineFailure()
        if (differing.isNotEmpty()) {
            // The baseline written just above is news to the session that took the snapshot in.
            applySession = bridge.remoteApplySession(serverId, profileId)
            differing.values.toList().dependenciesFirst().chunked(pageLimit.toInt()).forEach { applyHere(it) }
        }
        val rows = affectedDigests(undigested).mapValues { (_, item) -> V4StoredDigest(item.digest, item.deleted) }
        if (invalidated.get() || localEditGeneration() != mergeGeneration) return@coroutineScope staleBaselineFailure()
        store.saveDigests(serverId, profileId, rows)

        logger.i {
            "v4 first merge: snapshot ${streamed.appliedCount} in $pulledMs ms (first page $firstShownMs ms), total ${msSince(mergeStart)} ms; " +
                "local ${exportPass.outgoing.size}, equal ${equal.size}, sent ${toSend.size}, applied $appliedCount"
        }
        val state = persistClock(
            initialState.copy(
                serverSeq = cursor,
                minReplayableSeq = minReplayable,
                lastSnapshotEtag = streamed.etag.takeIf { cursor == streamed.head.serverSeq },
                initialSyncCompleted = true,
            ),
            clock,
        )
        domainProgress.save(serverId, profileId, domainPolicy.enabledKeys)
        V4SyncRunResult.Synced(
            serverSeq = state.serverSeq,
            uploadedCount = uploadedCount,
            appliedCount = appliedCount,
            pendingOutboxCount = store.countPendingOutbox(serverId, profileId, domainPolicy),
            wasNoOpReconnect = false,
        )
    }

    private val V4WireRecord.digestKey get() = V4DigestKey(domain, entityType, entityKey)
    private val V4OutgoingItem.digestKey get() = V4DigestKey(domain, entityType, entityKey)

    /** The digest this device would hold after applying the record, or a value no live row has. */
    private fun V4WireRecord.digestIfApplied(): String = when {
        deleted -> ""
        else -> bridge.remoteDigest(this) ?: V4LocalDigest.of(V4ItemDraft(domain, entityType, entityKey, payload))
    }

    private fun staleBaselineFailure(): V4SyncRunResult.Failed = V4SyncRunResult.Failed(
        reason = "Local edits changed during the first sync; it will be retried",
        retryable = true,
    )

    private sealed interface ChangeGather {
        class Gathered(val minReplayableSeq: Long, val appliedCount: Int) : ChangeGather
        object Replayed : ChangeGather
        class Failed(val failure: V4SyncRunResult.Failed) : ChangeGather
    }

    /**
     * Pulls only the Core's records that existed before our upload ([preHead] and below), skipping
     * entities the phone just uploaded: those already hold the phone's accepted version. Records after
     * [preHead] are either our own receipts or newer writes, and the next changes pass covers those.
     */
    private suspend fun applyChangesExcept(
        accessToken: String,
        uploadedKeys: Set<V4DigestKey>,
        preHead: Long,
        clock: V4HlcClock,
    ): ChangeGather {
        var cursor = 0L
        var minReplayable = 0L
        var applied = 0
        val applySession = bridge.remoteApplySession(serverId, profileId)
        while (cursor < preHead) {
            when (val res = http.changes(accessToken, sinceSeq = cursor, limit = CHANGES_PAGE_SIZE)) {
                is CoreHttpResult.Success -> {
                    val page = res.value
                    minReplayable = page.minReplayableSeq
                    val existing = page.changes.filter { it.serverSeq <= preHead }
                    existing.forEach { clock.observe(it.hlc) }
                    val records = enabled(existing).filter {
                        V4DigestKey(it.domain, it.entityType, it.entityKey) !in uploadedKeys
                    }
                    if (records.isNotEmpty()) applyRemoteRecordsWithBaseline(records, applySession)
                    applied += records.size
                    cursor = maxOf(cursor, page.nextSeq)
                    // The feed ended before the pre-upload head: the Core rewound, so the snapshot decides.
                    if (!page.hasMore && cursor < preHead) return ChangeGather.Replayed
                }
                is CoreHttpResult.Failure -> {
                    if (res.statusCode == 410) return ChangeGather.Replayed
                    return ChangeGather.Failed(
                        V4SyncRunResult.Failed(
                            reason = res.errorEnvelope?.error?.message ?: "HTTP ${res.statusCode}",
                            statusCode = res.statusCode,
                            retryable = res.statusCode >= 500 || res.statusCode == 429,
                        ),
                    )
                }
            }
        }
        return ChangeGather.Gathered(minReplayable, applied)
    }

    /** Page size for snapshot paging, or null when the Core only serves the single full snapshot. */
    private fun snapshotPageLimit(capabilities: V4CapabilitiesResponse): Long? {
        if (!capabilities.supportsPagedSnapshot) return null
        return (capabilities.maxSnapshotPageItems.takeIf { it > 0 } ?: DEFAULT_SNAPSHOT_PAGE_ITEMS).toLong()
    }

    /**
     * Streams snapshot pages and applies each page immediately when the Core supports dependency-ordered
     * cursor pagination (`nextCursor != null`), or when the snapshot fits in a single page (`!hasMore`).
     * Falls back to `afterSeq` buffering only when `hasMore && nextCursor == null` (older Core).
     */
    private suspend fun streamSnapshotPages(
        accessToken: String,
        pageLimit: Long?,
        missingReason: String,
        firstPageLimit: Long? = pageLimit,
        onPage: suspend (List<V4WireRecord>) -> Unit,
    ): SnapshotStream {
        if (pageLimit == null) {
            return when (val res = http.snapshot(accessToken)) {
                is CoreHttpResult.Success -> {
                    val snap = res.value
                        ?: return SnapshotStream.Failed(V4SyncRunResult.Failed(missingReason, statusCode = 304))
                    onPage(snap.records)
                    SnapshotStream.Streamed(snap, res.etag, snap.records.size)
                }
                is CoreHttpResult.Failure -> SnapshotStream.Failed(snapshotFailure(res.errorEnvelope, res.statusCode))
            }
        }

        return coroutineScope {
        data class RequestCursor(val first: Boolean, val cursor: String? = null, val afterSeq: Long? = null)
        // Beside the page being applied, one waits here and one more in the producer's hands: enough to keep
        // the download going while the local export is read, without holding a whole library in memory.
        val pages = Channel<CoreHttpResult<V4SnapshotResponse?>>(capacity = 1)
        val producer = launch {
            var requestCursor = RequestCursor(first = true)
            var snapshotAsOfSeq: Long? = null
            try {
                while (true) {
                    val fetchStart = System.nanoTime()
                    val response = when {
                        requestCursor.first -> http.snapshot(accessToken, limit = firstPageLimit, order = "dependency")
                        requestCursor.cursor != null -> http.snapshot(
                            accessToken, limit = pageLimit, asOfSeq = snapshotAsOfSeq,
                            order = "dependency", cursor = requestCursor.cursor,
                        )
                        else -> http.snapshot(accessToken, afterSeq = requestCursor.afterSeq, limit = pageLimit)
                    }
                    val fetchedPageCount = (response as? CoreHttpResult.Success)?.value?.records?.size ?: 0
                    logger.i {
                        "v4 snapshot page fetch: ${(System.nanoTime() - fetchStart) / 1_000_000} ms, records=$fetchedPageCount"
                    }
                    pages.send(response)
                    val page = (response as? CoreHttpResult.Success)?.value ?: break
                    if (snapshotAsOfSeq == null) snapshotAsOfSeq = page.serverSeq
                    if (!page.hasMore) break
                    requestCursor = if (page.nextCursor != null) {
                        RequestCursor(first = false, cursor = page.nextCursor)
                    } else {
                        RequestCursor(first = false, afterSeq = page.nextAfterSeq)
                    }
                }
                pages.close()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Throwable) {
                pages.close(error)
            }
        }

        var head: V4SnapshotResponse? = null
        var etag: String? = null
        var afterSeq: Long? = null
        var cursor: String? = null
        var asOfSeq: Long? = null
        var totalRecords = 0
        var fallbackBuffer: ArrayList<V4WireRecord>? = null
        try {
            for (res in pages) {
                when (res) {
                    is CoreHttpResult.Failure -> return@coroutineScope SnapshotStream.Failed(snapshotFailure(res.errorEnvelope, res.statusCode))
                    is CoreHttpResult.Success -> {
                        val page = res.value ?: return@coroutineScope SnapshotStream.Failed(
                            V4SyncRunResult.Failed(
                                if (head == null) missingReason else "Core returned no snapshot page after seq ${afterSeq ?: 0L}",
                                statusCode = 304,
                            ),
                        )
                        val first = head ?: page.also {
                            head = it
                            etag = res.etag
                            asOfSeq = it.serverSeq
                        }
                        totalRecords += page.records.size

                        if (fallbackBuffer != null) {
                            fallbackBuffer.addAll(page.records)
                            if (!page.hasMore) {
                                onPage(fallbackBuffer)
                                return@coroutineScope SnapshotStream.Streamed(first, etag, totalRecords)
                            }
                        } else if (!page.hasMore || page.nextCursor != null) {
                            onPage(page.records)
                            if (!page.hasMore) return@coroutineScope SnapshotStream.Streamed(first, etag, totalRecords)
                        } else {
                            // Older Core ignored order=dependency and returned hasMore=true with nextCursor=null.
                            fallbackBuffer = ArrayList(page.records)
                        }

                        val nextCursor = page.nextCursor
                        if (nextCursor != null) {
                            if (nextCursor == cursor) {
                                return@coroutineScope SnapshotStream.Failed(V4SyncRunResult.Failed("Core snapshot page did not advance cursor $cursor"))
                            }
                            cursor = nextCursor
                        } else {
                            val previous = afterSeq ?: 0L
                            if (page.nextAfterSeq <= previous) {
                                return@coroutineScope SnapshotStream.Failed(V4SyncRunResult.Failed("Core snapshot page did not advance past seq $previous"))
                            }
                            afterSeq = page.nextAfterSeq
                        }
                    }
                }
            }
            SnapshotStream.Failed(V4SyncRunResult.Failed("Core snapshot page stream ended unexpectedly"))
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (error: Throwable) {
            SnapshotStream.Failed(V4SyncRunResult.Failed(error.message ?: "Snapshot page request failed"))
        } finally {
            producer.cancel()
            pages.cancel()
        }
        }
    }

    private fun snapshotFailure(envelope: CoreErrorEnvelope?, statusCode: Int) = V4SyncRunResult.Failed(
        reason = envelope?.error?.message ?: "HTTP $statusCode",
        statusCode = statusCode,
        retryable = statusCode >= 500 || statusCode == 429,
    )

    /** Sends back what [V4DomainBridge.furtherThan] keeps. What cannot go now waits for the next sync. */
    private suspend fun answerFurtherLocked(
        accessToken: String,
        state: V4SyncCursorState,
        records: List<V4WireRecord>,
        clock: V4HlcClock,
    ): Int {
        val further = bridge.furtherThan(serverId, profileId, records)
        if (further.isEmpty()) return 0
        for (draft in further) {
            store.enqueueOutbox(
                serverId, profileId, draft.domain, draft.entityType, draft.entityKey,
                deleted = false, hlc = clock.next(), payload = draft.payload,
            )
        }
        return (drainOutboxLocked(accessToken, state) as? V4SyncRunResult.Synced)?.uploadedCount ?: 0
    }

    private suspend fun drainOutboxLocked(
        accessToken: String,
        state: V4SyncCursorState,
    ): V4SyncRunResult {
        var uploaded = 0
        var latestSeq = state.serverSeq

        while (true) {
            val (sendable, unsendable) = store
                .loadDueOutbox(serverId, profileId, domainPolicy, limit = DELTA_BATCH_SIZE.toLong())
                .partition { domainPolicy.carriesKey(it.domain, it.entity_type, it.entity_key) }
            // This Core never held these keys, or the key names no particular work: nothing to tell it.
            if (unsendable.isNotEmpty()) store.acknowledgeMutations(unsendable.map { it.client_mutation_id })
            val due = sendable
                .filter { row ->
                    val payload = runCatching { json.parseToJsonElement(row.payload_json) }.getOrNull()
                    domainPolicy.allows(row.domain, row.entity_type, row.entity_key, payload)
                }
            if (due.isEmpty()) {
                if (unsendable.isEmpty()) break
                continue
            }

            val outgoing = due.map { row ->
                V4OutgoingItem(
                    clientMutationId = row.client_mutation_id,
                    domain = row.domain,
                    entityType = row.entity_type,
                    entityKey = row.entity_key,
                    deleted = row.deleted != 0L,
                    hlc = V4Hlc(
                        tsMs = row.hlc_ts_ms,
                        counter = row.hlc_counter,
                        deviceId = row.hlc_device_id,
                    ),
                    payload = runCatching { json.parseToJsonElement(row.payload_json) }
                        .getOrDefault(JsonNull),
                )
            }

            when (val res = http.pushDeltas(accessToken, outgoing)) {
                is CoreHttpResult.Success -> {
                    val summary = res.value
                    latestSeq = maxOf(latestSeq, summary.serverSeq)
                    val rejectedById = summary.rejected
                        .mapNotNull { it.clientMutationId?.let { id -> id to "${it.code}: ${it.message}" } }
                        .toMap()

                    if (invalidated.get()) {
                        return V4SyncRunResult.Failed(reason = "Engine invalidated", retryable = false)
                    }
                    val ackedIds = due
                        .map { it.client_mutation_id }
                        .filter { it !in rejectedById }
                    store.acknowledgeMutations(ackedIds)
                    uploaded += summary.acceptedCount + summary.mergedCount

                    // Isolate per-item rejections with backoff instead of dropping valid neighbors.
                    due.forEach { row ->
                        val err = rejectedById[row.client_mutation_id]
                        if (err != null) {
                            val backoff = computeBackoffMs(row.attempts + 1)
                            store.recordFailure(row.client_mutation_id, backoff, err)
                        }
                    }
                    if (ackedIds.isEmpty()) break
                }
                is CoreHttpResult.Failure -> {
                    val retryable = res.statusCode >= 500 || res.statusCode == 429
                    due.forEach { row ->
                        store.recordFailure(
                            clientMutationId = row.client_mutation_id,
                            backoffMs = computeBackoffMs(row.attempts + 1),
                            error = "HTTP ${res.statusCode}",
                        )
                    }
                    return V4SyncRunResult.Failed(
                        reason = res.errorEnvelope?.error?.message ?: "HTTP ${res.statusCode}",
                        statusCode = res.statusCode,
                        retryable = retryable,
                    )
                }
            }
        }

        return V4SyncRunResult.Synced(
            serverSeq = latestSeq,
            uploadedCount = uploaded,
            appliedCount = 0,
            pendingOutboxCount = store.countPendingOutbox(serverId, profileId, domainPolicy),
            wasNoOpReconnect = uploaded == 0,
        )
    }

    private fun computeBackoffMs(attempts: Long): Long {
        val exp = 1L shl min(attempts.toInt(), 8)
        return (exp * 2_000L).coerceAtMost(15 * 60 * 1_000L)
    }

    companion object {
        private const val BULK_CHUNK_SIZE = 20_000
        private const val FIRST_UPLOAD_CHUNK_SIZE = 6_000
        private const val FIRST_PAGE_ITEMS = 1_000L
        private const val DELTA_BATCH_SIZE = 250
        private const val CHANGES_PAGE_SIZE = 2_000
        private const val DEFAULT_SNAPSHOT_PAGE_ITEMS = 5_000
    }
}
