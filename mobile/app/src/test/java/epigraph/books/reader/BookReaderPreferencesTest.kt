package epigraph.books.reader

import eu.kanade.tachiyomi.core.preference.Preference
import eu.kanade.tachiyomi.core.preference.PreferenceStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import android.content.pm.ActivityInfo
import eu.kanade.tachiyomi.ui.reader.settings.OrientationType
import yokai.domain.ui.settings.ReaderPreferences

class BookReaderPreferencesTest {
    @Test
    fun `novel and book typography share persisted font size and scale`() {
        val store = MemoryPreferenceStore()
        val books = BookReaderPreferences(store)
        val novels = ReaderPreferences(store)

        novels.novelFontSize.set(24)
        assertEquals(1.5f, books.epubFontScale.get())

        books.epubFontScale.set(1.25f)
        assertEquals(20, novels.novelFontSize.get())
    }

    @Test
    fun `novel font size range mirrors without clamping values from 8 through 40`() {
        val store = MemoryPreferenceStore()
        val books = BookReaderPreferences(store)
        val novels = ReaderPreferences(store)

        novels.novelFontSize.set(8)
        assertEquals(0.5f, books.epubFontScale.get())

        novels.novelFontSize.set(40)
        assertEquals(2.5f, books.epubFontScale.get())

        books.epubFontScale.set(0.5f)
        assertEquals(8, novels.novelFontSize.get())

        books.epubFontScale.set(2.5f)
        assertEquals(40, novels.novelFontSize.get())
    }

    @Test
    fun `novel and book appearance controls and tts share persisted values`() {
        val store = MemoryPreferenceStore()
        val books = BookReaderPreferences(store)
        val novels = ReaderPreferences(store)

        novels.novelLineHeight.set(1.8f)
        novels.novelParagraphSpacing.set(0.75f)
        novels.novelTextAlign.set("justify")
        novels.novelTheme.set("grey")
        novels.novelFontFamily.set("Georgia, serif")
        novels.novelMarginsCropped.set(true)
        novels.novelCustomBrightness.set(true)
        novels.novelCustomBrightnessValue.set(35)
        novels.novelColorFilter.set(true)
        novels.novelColorFilterValue.set(72)
        novels.novelColorFilterMode.set(2)
        novels.novelGrayscale.set(true)
        novels.novelInvertedColors.set(true)
        novels.novelFullscreen.set(false)
        novels.novelKeepScreenOn.set(true)
        novels.novelVolumeKeysScroll.set(true)
        novels.novelSwipeNavigation.set(true)
        novels.novelDoubleTapAction.set(2)
        novels.novelLongTapAction.set(3)
        novels.novelTtsSpeed.set(1.3f)
        novels.novelTtsPitch.set(0.9f)
        novels.novelTtsVoice.set("voice-id")
        novels.novelDefaultOrientationType.set(OrientationType.PORTRAIT.flagValue)

        assertEquals(1.8f, books.epubLineHeight.get())
        assertEquals(0.75f, books.epubParagraphSpacing.get())
        assertEquals("justified", books.epubTextAlign.get())
        assertEquals("grey", books.epubTheme.get())
        assertEquals("serif", books.epubFontFamily.get())
        assertTrue(books.marginsCropped.get())
        assertTrue(books.customBrightness.get())
        assertEquals(35, books.customBrightnessValue.get())
        assertTrue(books.colorFilterEnabled.get())
        assertEquals(72, books.colorFilterValue.get())
        assertEquals(2, books.colorFilterMode.get())
        assertTrue(books.grayscale.get())
        assertTrue(books.invertedColors.get())
        assertFalse(books.fullscreen.get())
        assertTrue(books.keepScreenOn.get())
        assertTrue(books.volumeKeys.get())
        assertTrue(books.swipeChapterNavigation.get())
        assertEquals(2, books.doubleTapAction.get())
        assertEquals(3, books.longTapAction.get())
        assertEquals(1.3f, books.ttsRate.get())
        assertEquals(0.9f, books.ttsPitch.get())
        assertEquals("voice-id", books.ttsVoice.get())
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT, books.orientation.get())

        books.epubTextAlign.set("justified")
        books.epubTheme.set("sepia")
        books.epubFontFamily.set("monospace")
        books.marginsCropped.set(false)
        books.orientation.set(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE)
        assertEquals("justify", novels.novelTextAlign.get())
        assertEquals("sepia", novels.novelTheme.get())
        assertEquals("monospace", novels.novelFontFamily.get())
        assertFalse(novels.novelMarginsCropped.get())
        assertEquals(OrientationType.LANDSCAPE.flagValue, novels.novelDefaultOrientationType.get())
        assertTrue(store.getBoolean("fullscreen", true).get())
        assertEquals(OrientationType.FREE.flagValue, store.getInt("pref_default_orientation_type_key", OrientationType.FREE.flagValue).get())
    }

    @Test
    fun `mirrored preference data store mirrors settings UI writes bidirectionally`() {
        val store = MemoryPreferenceStore()
        val books = BookReaderPreferences(store)
        val novels = ReaderPreferences(store)

        val novelThemeStore = (novels.novelTheme as MirroredPreference<*, *>).asPreferenceDataStore()
        novelThemeStore.putString(novels.novelTheme.key(), "sepia")
        assertEquals("sepia", novelThemeStore.getString(novels.novelTheme.key(), "app"))
        assertEquals("sepia", books.epubTheme.get())

        val bookThemeStore = (books.epubTheme as MirroredPreference<*, *>).asPreferenceDataStore()
        bookThemeStore.putString(books.epubTheme.key(), "oled")
        assertEquals("oled", bookThemeStore.getString(books.epubTheme.key(), "system"))
        assertEquals("black", novels.novelTheme.get())

        val novelFontSizeStore = (novels.novelFontSize as MirroredPreference<*, *>).asPreferenceDataStore()
        novelFontSizeStore.putInt(novels.novelFontSize.key(), 24)
        assertEquals(24, novelFontSizeStore.getInt(novels.novelFontSize.key(), 16))
        assertEquals(1.5f, books.epubFontScale.get())

        val novelOrientationStore = (novels.novelDefaultOrientationType as MirroredPreference<*, *>).asPreferenceDataStore()
        novelOrientationStore.putInt(novels.novelDefaultOrientationType.key(), OrientationType.PORTRAIT.flagValue)
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT, books.orientation.get())

        val bookKeepScreenStore = (books.keepScreenOn as MirroredPreference<*, *>).asPreferenceDataStore()
        bookKeepScreenStore.putBoolean(books.keepScreenOn.key(), true)
        assertTrue(novels.novelKeepScreenOn.get())
        assertTrue(store.getBoolean("fullscreen", true).get())
    }

    @Test
    fun `legacy migration preserves book settings and runs once`() {
        val preferences = BookReaderPreferences(MemoryPreferenceStore())
        val legacyValues = mutableMapOf<String, Any>(
            "epub_font_scale" to 1.5f,
            "epub_font_family" to "monospace",
            "pdf_two_page" to true,
            "pdf_night_mode" to true,
            "tts_rate" to 1.25f,
        )
        val legacy = legacyValues.asLegacyPreferences()

        preferences.migrateLegacy(legacy)

        assertEquals(1.5f, preferences.epubFontScale.get())
        assertEquals("monospace", preferences.epubFontFamily.get())
        assertTrue(preferences.pdfTwoPage.get())
        assertTrue(preferences.invertedColors.get())
        assertEquals(1.25f, preferences.ttsRate.get())
        assertTrue(preferences.legacyMigrationComplete.get())

        legacyValues["epub_font_scale"] = 0.8f
        legacyValues["pdf_two_page"] = false
        preferences.migrateLegacy(legacyValues.asLegacyPreferences())

        assertEquals(1.5f, preferences.epubFontScale.get())
        assertTrue(preferences.pdfTwoPage.get())
        assertFalse(preferences.customBrightness.get())
    }

    @Test
    fun `reader reset restores defaults without deleting migration state`() {
        val preferences = BookReaderPreferences(MemoryPreferenceStore())
        preferences.epubTheme.set("oled")
        preferences.pdfTwoPage.set(true)
        preferences.invertedColors.set(true)
        preferences.legacyMigrationComplete.set(true)

        preferences.resetReaderSettingsToDefaults()

        assertEquals("system", preferences.epubTheme.get())
        assertFalse(preferences.pdfTwoPage.get())
        assertFalse(preferences.invertedColors.get())
        assertTrue(preferences.legacyMigrationComplete.get())
    }
}

private fun Map<String, Any>.asLegacyPreferences() = object : LegacyBookReaderPreferences {
    override fun float(key: String) = this@asLegacyPreferences[key] as? Float
    override fun int(key: String) = this@asLegacyPreferences[key] as? Int
    override fun string(key: String) = this@asLegacyPreferences[key] as? String
    override fun boolean(key: String) = this@asLegacyPreferences[key] as? Boolean
}

private class MemoryPreferenceStore : PreferenceStore {
    private val values = mutableMapOf<String, Any?>()

    override fun getString(key: String, defaultValue: String) = preference(key, defaultValue)
    override fun getLong(key: String, defaultValue: Long) = preference(key, defaultValue)
    override fun getInt(key: String, defaultValue: Int) = preference(key, defaultValue)
    override fun getFloat(key: String, defaultValue: Float) = preference(key, defaultValue)
    override fun getBoolean(key: String, defaultValue: Boolean) = preference(key, defaultValue)
    override fun getStringSet(key: String, defaultValue: Set<String>) = preference(key, defaultValue)
    override fun <T> getObject(key: String, defaultValue: T, serializer: (T) -> String, deserializer: (String) -> T) =
        preference(key, defaultValue)
    override fun getAll(): Map<String, *> = values.toMap()

    private fun <T> preference(key: String, defaultValue: T): Preference<T> = MemoryPreference(key, defaultValue, values)
}

private class MemoryPreference<T>(
    private val preferenceKey: String,
    private val fallback: T,
    private val values: MutableMap<String, Any?>,
) : Preference<T> {
    private val state = MutableStateFlow(get())

    override fun key() = preferenceKey
    @Suppress("UNCHECKED_CAST")
    override fun get(): T = values[preferenceKey] as? T ?: fallback
    override fun set(value: T) { values[preferenceKey] = value; state.value = value }
    override fun isSet() = preferenceKey in values
    override fun delete() { values.remove(preferenceKey); state.value = fallback }
    override fun defaultValue() = fallback
    override fun changes(): Flow<T> = state
    override fun stateIn(scope: CoroutineScope): StateFlow<T> = state
}
