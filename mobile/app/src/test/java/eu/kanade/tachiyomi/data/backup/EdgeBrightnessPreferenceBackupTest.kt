package eu.kanade.tachiyomi.data.backup

import android.content.Context
import eu.kanade.tachiyomi.core.preference.InMemoryPreferenceStore
import eu.kanade.tachiyomi.data.backup.create.BackupCreatorJob
import eu.kanade.tachiyomi.data.backup.create.creators.PreferenceBackupCreator
import eu.kanade.tachiyomi.data.backup.models.BackupPreference
import eu.kanade.tachiyomi.data.backup.models.IntPreferenceValue
import eu.kanade.tachiyomi.data.backup.restore.restorers.PreferenceBackupRestorer
import eu.kanade.tachiyomi.data.preference.PreferencesHelper
import eu.kanade.tachiyomi.data.library.LibraryUpdateJob
import eu.kanade.tachiyomi.extension.ExtensionUpdateJob
import eu.kanade.tachiyomi.source.SourceManager
import io.mockk.coEvery
import io.mockk.every
import io.mockk.just
import io.mockk.mockk
import io.mockk.mockkObject
import io.mockk.unmockkObject
import io.mockk.Runs
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import yokai.domain.category.interactor.GetCategories

class EdgeBrightnessPreferenceBackupTest {
    private val values = linkedMapOf(
        "pref_reader_brightness_edge_swipe" to true,
        "pref_reader_brightness_edge_width_percent" to 170,
        "pref_reader_brightness_edge_height_percent" to 74,
        "pref_reader_brightness_edge_vertical_position" to 2,
        "pref_reader_brightness_edge_range_percent" to 125,
        "pref_reader_brightness_edge_side" to 1,
    )

    @Test
    fun `all edge brightness preferences are backed up and restored`() = runBlocking {
        val source = InMemoryPreferenceStore()
        source.getBoolean("pref_reader_brightness_edge_swipe", true).set(values.getValue("pref_reader_brightness_edge_swipe") as Boolean)
        values.filterValues { it is Int }.forEach { (key, value) -> source.getInt(key, value as Int).set(value) }
        val creator = PreferenceBackupCreator(mockk<SourceManager>(relaxed = true), source)

        val backup = creator.createApp().filter { it.key.startsWith("pref_reader_brightness_edge_") }

        assertEquals(6, backup.size)
        assertEquals(values.keys, backup.map { it.key }.toSet())
        assertEquals(IntPreferenceValue(170), backup.value("pref_reader_brightness_edge_width_percent"))

        val restored = InMemoryPreferenceStore()
        val categories = mockk<GetCategories>()
        coEvery { categories.await(any()) } returns emptyList()
        val context = mockk<Context>(relaxed = true)
        val helper = PreferencesHelper(mockk(relaxed = true), restored)
        mockkObject(ExtensionUpdateJob.Companion, LibraryUpdateJob.Companion, BackupCreatorJob.Companion)
        every { ExtensionUpdateJob.setupTask(any()) } just Runs
        every { LibraryUpdateJob.setupTask(any()) } just Runs
        every { BackupCreatorJob.setupTask(any()) } just Runs
        try {
            PreferenceBackupRestorer(context, restored, helper, categories)
                .restoreAppPreferences(backup, emptyList()) {}
        } finally {
            unmockkObject(ExtensionUpdateJob.Companion, LibraryUpdateJob.Companion, BackupCreatorJob.Companion)
        }

        assertEquals(true, restored.getBoolean("pref_reader_brightness_edge_swipe", false).get())
        assertEquals(170, restored.getInt("pref_reader_brightness_edge_width_percent", 0).get())
        assertEquals(74, restored.getInt("pref_reader_brightness_edge_height_percent", 0).get())
        assertEquals(2, restored.getInt("pref_reader_brightness_edge_vertical_position", 0).get())
        assertEquals(125, restored.getInt("pref_reader_brightness_edge_range_percent", 0).get())
        assertEquals(1, restored.getInt("pref_reader_brightness_edge_side", 0).get())
    }

    private fun List<BackupPreference>.value(key: String) = first { it.key == key }.value
}
