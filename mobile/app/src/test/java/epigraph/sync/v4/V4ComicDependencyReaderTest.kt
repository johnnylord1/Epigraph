package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter

class V4ComicDependencyReaderTest {
    @Test
    fun `reads active comic package and source ids from the local v4 map`() = runTest {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        Database.Schema.create(driver)
        val db = Database(
            driver = driver,
            chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
            mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
        )
        driver.use {
            val handler = AndroidDatabaseHandler(db, driver)
            V4ExtensionInventoryBridge(handler).applyRemoteRecords(
                "server",
                "main",
                listOf(
                    V4WireRecord(
                        serverSeq = 1,
                        domain = "extensions",
                        entityType = "extension.installed",
                        entityKey = "comic:eu.example.reader",
                        deleted = false,
                        hlc = V4Hlc(1, 0, "desktop"),
                        originDeviceId = "desktop",
                        payload = buildJsonObject {
                            put("kind", "comic")
                            put("packageId", "eu.example.reader")
                            put("name", "Example Reader")
                            put("versionName", "1.2.0")
                            put("versionCode", 12)
                            put("lang", "en")
                            put("repoUrl", "https://example.org/extensions/")
                            put("sourceIds", kotlinx.serialization.json.buildJsonArray {
                                add(JsonPrimitive(123L))
                                add(JsonPrimitive(456L))
                            })
                        },
                        updatedAtMs = 1,
                    ),
                ),
            )

            val inventory = V4ComicDependencyReader(handler).read("server", "main")

            assertEquals("server", inventory.serverId)
            assertEquals("main", inventory.profileId)
            assertEquals("eu.example.reader", inventory.extensions.single().packageName)
            assertEquals("Example Reader", inventory.extensions.single().displayName)
            assertEquals(listOf("123", "456"), inventory.extensions.single().sources.map { it.id })
            assertEquals("https://example.org/extensions/", inventory.extensions.single().storeIndexUrl)
        }
    }
}
