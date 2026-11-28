package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import epigraph.contract.SourcePreferenceValue
import epigraph.sync.OfferedSourcePreference
import epigraph.sync.SourcePreferenceStore
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter

class V4ExtensionPreferencesTest {
    private class FixedStore(private val offered: Map<String, List<OfferedSourcePreference>>) : SourcePreferenceStore {
        override suspend fun installedSources() = offered
        override suspend fun write(sourceId: String, key: String, value: SourcePreferenceValue) = false
    }

    private class MutableStore(
        private val offered: Map<String, List<OfferedSourcePreference>>,
    ) : SourcePreferenceStore {
        val values = mutableMapOf<Pair<String, String>, SourcePreferenceValue>()

        override suspend fun installedSources() = offered.mapValues { (owner, settings) ->
            settings.map { setting ->
                setting.copy(current = values[owner to setting.key] ?: setting.current)
            }
        }

        override suspend fun write(sourceId: String, key: String, value: SourcePreferenceValue): Boolean {
            values[sourceId to key] = value
            return true
        }

        override suspend fun reset(sourceId: String, key: String): Boolean {
            values.remove(sourceId to key)
            return true
        }
    }

    @Test
    fun `two exports with different clocks give equal digests`() = runTest {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        driver.use {
            Database.Schema.create(driver)
            val db = Database(
                driver = driver,
                chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
                mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
            )
            val comic = FixedStore(
                mapOf(
                    "123456" to listOf(
                        OfferedSourcePreference(
                            key = "orientation",
                            valueType = SourcePreferenceValue.Text("").valueType,
                            entryValues = listOf("ltr", "rtl"),
                            current = SourcePreferenceValue.Text("rtl"),
                        ),
                    ),
                ),
            )
            val novel = FixedStore(
                mapOf(
                    "novel-plugin" to listOf(
                        OfferedSourcePreference(
                            key = "fontSize",
                            valueType = SourcePreferenceValue.Flag(false).valueType,
                            entryValues = null,
                            current = SourcePreferenceValue.Flag(true),
                        ),
                    ),
                ),
            )
            val bridge = V4ExtensionPreferences(AndroidDatabaseHandler(db, driver), comic, novel)

            val digestsBefore = bridge.digestSnapshot("srv", "main")
            val early = bridge.exportLocalSnapshot("srv", "main", V4HlcClock("phone-1", wallClockMs = { 100L }))
            val late = bridge.exportLocalSnapshot("srv", "main", V4HlcClock("phone-1", wallClockMs = { 9_000_000L }))

            assertTrue(digestsBefore.isNotEmpty())
            assertTrue(early.map { it.hlc } != late.map { it.hlc }, "Test clocks must actually differ")
            assertEquals(early.map { it.payload }, late.map { it.payload })
            assertEquals(digestsBefore, bridge.digestSnapshot("srv", "main"))
        }
    }

    @Test
    fun `remote preference is drained as soon as the installed target receives it`() = runTest {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        driver.use {
            Database.Schema.create(driver)
            val db = Database(
                driver = driver,
                chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
                mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
            )
            val setting = OfferedSourcePreference(
                key = "enabled",
                valueType = SourcePreferenceValue.Flag(false).valueType,
                entryValues = null,
                current = null,
            )
            val comic = MutableStore(mapOf("123456" to listOf(setting)))
            val bridge = V4ExtensionPreferences(
                AndroidDatabaseHandler(db, driver),
                comic,
                MutableStore(emptyMap()),
            )
            val remote = V4WireRecord(
                serverSeq = 1,
                domain = "preferences",
                entityType = "extension.pref",
                entityKey = "comic:123456:enabled",
                deleted = false,
                hlc = V4Hlc(10_000, 0, "desktop"),
                originDeviceId = "desktop",
                payload = buildJsonObject {
                    put("valueType", "boolean")
                    put("value", true)
                },
                updatedAtMs = 10_000,
            )

            bridge.applyRemoteRecords("srv", "main", listOf(remote))

            assertEquals(SourcePreferenceValue.Flag(true), comic.values["123456" to "enabled"])
            assertTrue(SqlDelightV4SyncStore(db, driver = driver).loadPendingExtensionPrefs("srv", "main", "comic").isEmpty())
            val key = V4DigestKey("preferences", "extension.pref", "comic:123456:enabled")
            val stored = SqlDelightV4SyncStore(db, driver = driver).loadDigests("srv", "main").getValue(key)
            assertEquals(bridge.digestSnapshot("srv", "main").single().digest, stored.digest)
            assertEquals(false, stored.deleted)
        }
    }

    @Test
    fun `explicit false after true remains an exported preference`() = runTest {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        driver.use {
            Database.Schema.create(driver)
            val db = Database(
                driver = driver,
                chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
                mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
            )
            val setting = OfferedSourcePreference(
                key = "enabled",
                valueType = SourcePreferenceValue.Flag(false).valueType,
                entryValues = null,
                current = null,
            )
            val novel = MutableStore(mapOf("wtrlab" to listOf(setting)))
            val comic = MutableStore(mapOf("123456" to listOf(setting)))
            val bridge = V4ExtensionPreferences(
                AndroidDatabaseHandler(db, driver),
                comic,
                novel,
            )

            comic.values["123456" to "enabled"] = SourcePreferenceValue.Flag(true)
            novel.values["wtrlab" to "enabled"] = SourcePreferenceValue.Flag(true)
            bridge.exportLocalSnapshot("srv", "main", V4HlcClock("phone-1"))
            comic.values["123456" to "enabled"] = SourcePreferenceValue.Flag(false)
            novel.values["wtrlab" to "enabled"] = SourcePreferenceValue.Flag(false)
            val outgoing = bridge.exportLocalSnapshot("srv", "main", V4HlcClock("phone-1"))
                .associateBy(V4OutgoingItem::entityKey)

            assertEquals(false, ((outgoing.getValue("comic:123456:enabled").payload as JsonObject).getValue("value")).let {
                (it as kotlinx.serialization.json.JsonPrimitive).booleanOrNull
            })
            assertEquals(false, ((outgoing.getValue("novel:wtrlab:enabled").payload as JsonObject).getValue("value")).let {
                (it as kotlinx.serialization.json.JsonPrimitive).booleanOrNull
            })
        }
    }

    @Test
    fun `local reset removes the preference from the bridge snapshot for V4 tombstoning`() = runTest {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        driver.use {
            Database.Schema.create(driver)
            val db = Database(
                driver = driver,
                chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
                mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
            )
            val setting = OfferedSourcePreference(
                key = "enabled",
                valueType = SourcePreferenceValue.Flag(false).valueType,
                entryValues = null,
                current = null,
            )
            val comic = MutableStore(mapOf("123456" to listOf(setting)))
            val novel = MutableStore(mapOf("wtrlab" to listOf(setting)))
            comic.values["123456" to "enabled"] = SourcePreferenceValue.Flag(true)
            novel.values["wtrlab" to "enabled"] = SourcePreferenceValue.Flag(true)
            val bridge = V4ExtensionPreferences(
                AndroidDatabaseHandler(db, driver),
                comic,
                novel,
            )

            assertEquals(2, bridge.digestSnapshot("srv", "main").size)
            comic.reset("123456", "enabled")
            novel.reset("wtrlab", "enabled")

            assertTrue(bridge.digestSnapshot("srv", "main").isEmpty())
        }
    }
}
