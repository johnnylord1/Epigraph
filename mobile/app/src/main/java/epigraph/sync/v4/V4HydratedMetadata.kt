package epigraph.sync.v4

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/** Keeps source-only metadata local while a V4 work retains the values it received from Core. */
internal const val V4_HYDRATION_BASELINE_KEY = "epigraph_v4_hydration_baseline"

internal fun captureV4HydrationBaseline(
    memo: JsonObject,
    artist: String?,
    author: String?,
    description: String?,
    genre: String?,
    status: Int,
    thumbnailUrl: String?,
    initialized: Boolean,
): JsonObject {
    if (memo[V4_HYDRATION_BASELINE_KEY] is JsonObject) return memo
    return JsonObject(memo + (V4_HYDRATION_BASELINE_KEY to buildJsonObject {
        put("artist", artist)
        put("author", author)
        put("description", description)
        put("genre", genre)
        put("status", status)
        put("thumbnailUrl", thumbnailUrl)
        put("initialized", initialized)
    }))
}

internal fun JsonObject.withoutV4HydrationBaseline(): JsonObject =
    if (V4_HYDRATION_BASELINE_KEY in this) JsonObject(this - V4_HYDRATION_BASELINE_KEY) else this

internal fun JsonObject.v4SyncedText(field: String, current: String?): String? {
    val baseline = this[V4_HYDRATION_BASELINE_KEY] as? JsonObject ?: return current
    return if (field in baseline) (baseline[field] as? JsonPrimitive)?.contentOrNull else current
}

internal fun JsonObject.v4SyncedLong(field: String, current: Long): Long {
    val baseline = this[V4_HYDRATION_BASELINE_KEY] as? JsonObject ?: return current
    return if (field in baseline) (baseline[field] as? JsonPrimitive)?.longOrNull ?: current else current
}

internal fun JsonObject.v4SyncedBoolean(field: String, current: Boolean): Boolean {
    val baseline = this[V4_HYDRATION_BASELINE_KEY] as? JsonObject ?: return current
    return if (field in baseline) (baseline[field] as? JsonPrimitive)?.booleanOrNull ?: current else current
}
