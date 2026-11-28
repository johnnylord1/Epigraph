package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter

class V4ExtensionInventoryBridgeTest {
    private fun createDb(): Pair<JdbcSqliteDriver, Database> {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        Database.Schema.create(driver)
        val db = Database(
            driver = driver,
            chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
            mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
        )
        return driver to db
    }

    @Test
    fun `two exports with different clocks give equal digests`() = runTest {
        val (driver, db) = createDb()
        driver.use {
            db.extension_reposQueries.upsert(
                base_url = "https://raw.githubusercontent.com/keiyoushi/extensions/repo",
                name = "Keiyoushi",
                short_name = "Kei",
                website = "https://keiyoushi.github.io",
                fingerprint = "abcdef1234",
            )
            val bridge = V4ExtensionInventoryBridge(
                handler = AndroidDatabaseHandler(db, driver),
                installedExtensionsProvider = {
                    listOf(
                        V4InstalledExtensionDescriptor(
                            kind = "comic",
                            packageId = "eu.kanade.tachiyomi.extension.en.toonily",
                            name = "Toonily",
                            versionName = "1.4.42",
                            versionCode = 42,
                            lang = "en",
                            signatureHash = "sig1",
                        ),
                    )
                },
            )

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
    fun `round-trips comic repos, novel repos, and installed extension descriptors without network`() = runTest {
        val (srcDriver, srcDb) = createDb()
        val (dstDriver, dstDb) = createDb()
        srcDriver.use {
            dstDriver.use {
                srcDb.extension_reposQueries.upsert(
                    base_url = "https://raw.githubusercontent.com/keiyoushi/extensions/repo",
                    name = "Keiyoushi",
                    short_name = "Kei",
                    website = "https://keiyoushi.github.io",
                    fingerprint = "abcdef1234",
                )
                srcDb.novel_reposQueries.insert(
                    "https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json",
                    "LNReader Official",
                )

                val srcBridge = V4ExtensionInventoryBridge(
                    handler = AndroidDatabaseHandler(srcDb, srcDriver),
                    installedExtensionsProvider = {
                        listOf(
                            V4InstalledExtensionDescriptor(
                                kind = "comic",
                                packageId = "eu.kanade.tachiyomi.extension.en.toonily",
                                name = "Toonily",
                                versionName = "1.4.42",
                                versionCode = 42,
                                lang = "en",
                                signatureHash = "sig1",
                                sourceIds = listOf(101L, 102L),
                            ),
                            V4InstalledExtensionDescriptor(
                                kind = "novel",
                                packageId = "novelfull",
                                name = "NovelFull",
                                versionName = "1.0.5",
                                lang = "en",
                            ),
                        )
                    },
                )

                val clock = V4HlcClock("phone-1", wallClockMs = { 10_000L })
                val exported = srcBridge.exportLocalSnapshot("srv", "main", clock)
                assertEquals(4, exported.size)
                val comicInstalled = exported.single { it.entityKey == "comic:eu.kanade.tachiyomi.extension.en.toonily" }
                assertEquals(
                    listOf(101L, 102L),
                    ((comicInstalled.payload as JsonObject)["sourceIds"] as JsonArray).map {
                        (it as JsonPrimitive).content.toLong()
                    },
                )

                val wire = exported.mapIndexed { idx, item ->
                    V4WireRecord(
                        serverSeq = idx + 1L,
                        domain = item.domain,
                        entityType = item.entityType,
                        entityKey = item.entityKey,
                        deleted = item.deleted,
                        hlc = item.hlc,
                        originDeviceId = "phone-1",
                        payload = item.payload,
                        updatedAtMs = 10_000L,
                    )
                }

                val dstBridge = V4ExtensionInventoryBridge(AndroidDatabaseHandler(dstDb, dstDriver))
                dstBridge.applyRemoteRecords("srv", "main", wire)

                val comicRepos = dstDb.extension_reposQueries.findAll().executeAsList()
                val novelRepos = dstDb.novel_reposQueries.findAll().executeAsList()
                assertEquals(1, comicRepos.size)
                assertEquals("Keiyoushi", comicRepos.first().name)
                assertEquals("abcdef1234", comicRepos.first().signing_key_fingerprint)
                assertEquals(1, novelRepos.size)
                assertEquals("LNReader Official", novelRepos.first().name)

                // Delete tombstone removes repo cleanly.
                val deleteWire = listOf(
                    V4WireRecord(
                        serverSeq = 10L,
                        domain = V4ExtensionInventoryBridge.DOMAIN,
                        entityType = V4ExtensionInventoryBridge.REPO,
                        entityKey = "novel:https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json",
                        deleted = true,
                        hlc = V4Hlc(20_000L, 0L, "phone-1"),
                        originDeviceId = "phone-1",
                        updatedAtMs = 20_000L,
                    ),
                )
                dstBridge.applyRemoteRecords("srv", "main", deleteWire)
                assertTrue(dstDb.novel_reposQueries.findAll().executeAsList().isEmpty())
            }
        }
    }

    @Test
    fun `exports comic repository URLs using the canonical base URL`() = runTest {
        val (driver, db) = createDb()
        driver.use {
            db.extension_reposQueries.upsert(
                base_url = "https://example.com/store/index.MIN.JSON/",
                name = "Store",
                short_name = "Ex",
                website = "https://example.com",
                fingerprint = "abcdef1234",
            )
            val bridge = V4ExtensionInventoryBridge(AndroidDatabaseHandler(db, driver))

            val item = bridge.exportLocalSnapshot("srv", "main", V4HlcClock("phone-1"))
                .single { it.entityType == V4ExtensionInventoryBridge.REPO }

            assertEquals("comic:https://example.com/store/", item.entityKey)
            assertEquals("https://example.com/store/", ((item.payload as JsonObject)["baseUrl"] as JsonPrimitive).content)
        }
    }

    @Test
    fun `exports installed extension origins normalized with signer and novel repo`() = runTest {
        val (driver, db) = createDb()
        driver.use {
            val bridge = V4ExtensionInventoryBridge(
                handler = AndroidDatabaseHandler(db, driver),
                installedExtensionsProvider = {
                    listOf(
                        V4InstalledExtensionDescriptor(
                            kind = "comic",
                            packageId = "comic.pkg",
                            name = "Comic",
                            versionName = "1.0",
                            signatureHash = "signer-sha256",
                            repoUrl = " https://example.com/store/index.MIN.JSON/ ",
                        ),
                        V4InstalledExtensionDescriptor(
                            kind = "novel",
                            packageId = "novel-plugin",
                            name = "Novel",
                            versionName = "1.0",
                            repoUrl = " https://plugins.example/repo/ ",
                        ),
                    )
                },
            )

            val installed = bridge.exportLocalSnapshot("srv", "main", V4HlcClock("phone"))
                .filter { it.entityType == V4ExtensionInventoryBridge.INSTALLED }
                .associateBy { it.entityKey }

            val comic = installed.getValue("comic:comic.pkg").payload as JsonObject
            assertEquals("signer-sha256", (comic["signatureHash"] as JsonPrimitive).content)
            assertEquals("https://example.com/store/", (comic["repoUrl"] as JsonPrimitive).content)

            val novel = installed.getValue("novel:novel-plugin").payload as JsonObject
            assertEquals("https://plugins.example/repo", (novel["repoUrl"] as JsonPrimitive).content)
        }
    }

    @Test
    fun `incoming comic index url preserves richer local repository metadata`() = runTest {
        val (driver, db) = createDb()
        driver.use {
            db.extension_reposQueries.upsert(
                base_url = "https://example.com/store",
                name = "Trusted Store",
                short_name = "Trusted",
                website = "https://example.com/about",
                fingerprint = "abcdef1234",
            )
            val bridge = V4ExtensionInventoryBridge(AndroidDatabaseHandler(db, driver))
            bridge.applyRemoteRecords(
                "srv",
                "main",
                listOf(
                    V4WireRecord(
                        serverSeq = 1,
                        domain = V4ExtensionInventoryBridge.DOMAIN,
                        entityType = V4ExtensionInventoryBridge.REPO,
                        entityKey = "comic:https://example.com/store/index.pb",
                        deleted = false,
                        hlc = V4Hlc(10_000, 0, "desktop"),
                        originDeviceId = "desktop",
                        payload = buildJsonObject {
                            put("kind", "comic")
                            put("baseUrl", "https://example.com/store/index.pb")
                            put("name", "https://example.com/store/index.pb")
                        },
                        updatedAtMs = 10_000,
                    ),
                ),
            )

            val repo = db.extension_reposQueries.findAll().executeAsList().single()
            assertEquals("https://example.com/store", repo.base_url)
            assertEquals("Trusted Store", repo.name)
            assertEquals("Trusted", repo.short_name)
            assertEquals("https://example.com/about", repo.website)
            assertEquals("abcdef1234", repo.signing_key_fingerprint)
        }
    }

    @Test
    fun `comic repository without a signer is retained and queued for hydration with no installed extensions`() = runTest {
        val (driver, db) = createDb()
        driver.use {
            var hydrationScheduled = 0
            val bridge = V4ExtensionInventoryBridge(
                handler = AndroidDatabaseHandler(db, driver),
                installedExtensionsProvider = { emptyList() },
                onComicRepoNeedsHydration = { hydrationScheduled++ },
            )
            bridge.applyRemoteRecords(
                "srv",
                "main",
                listOf(
                    V4WireRecord(
                        serverSeq = 1,
                        domain = V4ExtensionInventoryBridge.DOMAIN,
                        entityType = V4ExtensionInventoryBridge.REPO,
                        entityKey = "comic:https://example.com/store",
                        deleted = false,
                        hlc = V4Hlc(10_000, 0, "desktop"),
                        originDeviceId = "desktop",
                        payload = buildJsonObject {
                            put("kind", "comic")
                            put("baseUrl", "https://example.com/store/index.pb")
                            put("name", "https://example.com/store")
                            put("shortName", "Desktop")
                            put("website", "https://example.com/store/index.pb")
                        },
                        updatedAtMs = 10_000,
                    ),
                ),
            )

            val repo = db.extension_reposQueries.findAll().executeAsList().single()
            assertEquals("https://example.com/store", repo.base_url)
            assertEquals("NOFINGERPRINT-V4", repo.signing_key_fingerprint)
            assertEquals(1, hydrationScheduled)
            assertTrue(bridge.exportLocalSnapshot("srv", "main", V4HlcClock("phone-1")).any {
                it.entityType == V4ExtensionInventoryBridge.REPO && it.entityKey == "comic:https://example.com/store/"
            })
        }
    }
}
