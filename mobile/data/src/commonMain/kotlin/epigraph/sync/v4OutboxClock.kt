package epigraph.sync

import epigraph.contract.DeviceId
import epigraph.sync.v4.V4Hlc
import tachiyomi.data.V4_outbox
import tachiyomi.data.V4_sync_state

/**
 * The next Sync V4 clock for a record queued outside the sync engine. Calibrated to the Core clock
 * like the engine's own records, so a skewed phone clock cannot discard progress other devices make
 * later, and past every clock this device already used for the record.
 */
internal fun nextV4Clock(state: V4_sync_state, previous: V4_outbox?, nowMs: Long, deviceId: DeviceId): V4Hlc {
    var next = V4Hlc(maxOf(1L, nowMs + state.clock_offset_ms), 0L, deviceId.value)
    for (known in listOfNotNull(
        V4Hlc(state.hlc_last_ts_ms, state.hlc_last_counter, deviceId.value),
        previous?.let { V4Hlc(it.hlc_ts_ms, it.hlc_counter, deviceId.value) },
    )) {
        if (next <= known) next = known.copy(counter = known.counter + 1L)
    }
    return next
}
