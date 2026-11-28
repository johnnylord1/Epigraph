package epigraph.sync.v4

import co.touchlab.kermit.Logger
import epigraph.sync.core.events.CoreBackgroundSyncReason
import epigraph.sync.core.events.CoreBackgroundSyncScheduler

/** Marks a V4 local edit before asking WorkManager to upload it. */
class V4LocalEditNotifier(
    private val markLocalEdit: () -> Unit,
    private val enqueueSync: () -> Unit,
) {
    constructor(
        coordinator: V4ProductionSyncCoordinator,
        scheduler: CoreBackgroundSyncScheduler,
    ) : this(
        markLocalEdit = coordinator::markLocalEditPending,
        enqueueSync = { scheduler.enqueue(CoreBackgroundSyncReason.OUTBOX_PENDING) },
    )

    fun notifyLocalEdit() {
        markLocalEdit()
        schedulePendingSync()
    }

    /** Wakes a pass for durable remote work that became applicable, without marking a local edit. */
    fun schedulePendingSync() {
        runCatching(enqueueSync)
            .onFailure { Logger.w { "Could not schedule a pending Core sync" } }
    }
}
