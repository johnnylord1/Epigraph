package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import eu.kanade.tachiyomi.source.syncedPluginNames
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter

class V4NovelSourceNameTest {
    @Test
    fun `a synced novel gets its source name from the plugin the other device reported`() = runTest {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        Database.Schema.create(driver)
        val db = Database(
            driver = driver,
            chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
            mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
        )
        driver.use {
            val handler = AndroidDatabaseHandler(db, driver)
            db.v4_syncQueries.upsertV4SyncState("server", "main", 1, 0, null, 0, 0, 0, 1, 1)
            V4NovelDomainBridge(handler, pluginLanguages = { emptyMap() }).applyRemoteRecords(
                "server",
                "main",
                listOf(
                    record("novels", "novel.work", V4PortableUrl.canonicalWorkKey("example.net", "/book.html"), buildJsonObject {
                        put("pluginId", "example.net")
                        put("sourceLang", "English")
                        put("url", "/book.html")
                        put("title", "A Book")
                    }),
                ),
            )
            assertEquals(emptyList<Any>(), db.aethon_syncQueries.selectNovelSourcePluginPayloads().executeAsList())

            V4ExtensionInventoryBridge(handler).applyRemoteRecords(
                "server",
                "main",
                listOf(
                    record("extensions", "extension.installed", "novel:example.net", buildJsonObject {
                        put("kind", "novel")
                        put("packageId", "example.net")
                        put("name", "Example Novels")
                    }),
                ),
            )

            val source = db.mangasQueries.findAll().executeAsList().single().source
            val rows = db.aethon_syncQueries.selectNovelSourcePluginPayloads().executeAsList()
            assertEquals(mapOf(source to "Example Novels"), syncedPluginNames(rows.map { it.source to it.payload_json }))
        }
    }

    @Test
    fun `a plugin report without a name is left out`() {
        assertEquals(
            mapOf(3L to "Named"),
            syncedPluginNames(listOf(1L to null, 2L to """{"name":" "}""", 3L to """{"name":"Named"}""", 4L to "not json")),
        )
    }

    private fun record(domain: String, type: String, key: String, payload: JsonObject) = V4WireRecord(
        serverSeq = 1,
        domain = domain,
        entityType = type,
        entityKey = key,
        deleted = false,
        hlc = V4Hlc(1, 0, "desktop"),
        originDeviceId = "desktop",
        payload = payload,
        updatedAtMs = 1,
    )
}
