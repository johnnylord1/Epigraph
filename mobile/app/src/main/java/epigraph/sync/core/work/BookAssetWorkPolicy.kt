package epigraph.sync.core.work

/** Limits retries and prevents queued work from crossing pairing boundaries. */
internal object BookAssetWorkPolicy {
    const val MAX_RETRIES = 5

    fun matchesPairing(
        requestedServerId: String?,
        requestedProfileId: String?,
        activeServerId: String,
        activeProfileId: String,
    ): Boolean = requestedServerId == activeServerId && requestedProfileId == activeProfileId

    fun shouldRetry(runAttemptCount: Int): Boolean = runAttemptCount < MAX_RETRIES
}
