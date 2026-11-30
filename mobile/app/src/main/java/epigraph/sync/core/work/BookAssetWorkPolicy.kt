package epigraph.sync.core.work

/** Small policy shared by the V4 scheduler and the durable asset worker. */
internal object BookAssetWorkPolicy {
    const val MAX_RETRIES = 5

    fun shouldSchedule(transferBookAssets: Boolean): Boolean = transferBookAssets

    fun matchesPairing(
        requestedServerId: String?,
        requestedProfileId: String?,
        activeServerId: String,
        activeProfileId: String,
    ): Boolean = requestedServerId == activeServerId && requestedProfileId == activeProfileId

    fun shouldRetry(runAttemptCount: Int): Boolean = runAttemptCount < MAX_RETRIES
}
