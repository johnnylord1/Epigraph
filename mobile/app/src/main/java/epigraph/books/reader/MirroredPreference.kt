package epigraph.books.reader

import androidx.preference.PreferenceDataStore
import eu.kanade.tachiyomi.core.preference.Preference

/** A preference that persists a converted value to a second, independent preference key. */
class MirroredPreference<A, B>(
    private val primary: Preference<A>,
    private val other: Preference<B>,
    private val convert: (A) -> B,
) : Preference<A> by primary {
    override fun set(value: A) {
        primary.set(value)
        other.set(convert(value))
    }

    /**
     * Bridges AndroidX Preference widgets bound via `bindTo(...)` so UI edits flow through [set]
     * and stay mirrored instead of writing straight to `SharedPreferences`.
     */
    fun asPreferenceDataStore(): PreferenceDataStore = object : PreferenceDataStore() {
        @Suppress("UNCHECKED_CAST")
        override fun putString(key: String, value: String?) {
            if (key == key() && value != null) (this@MirroredPreference as Preference<String>).set(value)
        }

        override fun getString(key: String, defValue: String?): String? =
            if (key == key()) (get() as? String) ?: defValue else defValue

        @Suppress("UNCHECKED_CAST")
        override fun putStringSet(key: String, values: MutableSet<String>?) {
            if (key == key() && values != null) {
                (this@MirroredPreference as Preference<Set<String>>).set(values.toSet())
            }
        }

        @Suppress("UNCHECKED_CAST")
        override fun getStringSet(key: String, defValues: MutableSet<String>?): MutableSet<String>? =
            if (key == key()) (get() as? Set<String>)?.toMutableSet() ?: defValues else defValues

        @Suppress("UNCHECKED_CAST")
        override fun putInt(key: String, value: Int) {
            if (key == key()) (this@MirroredPreference as Preference<Int>).set(value)
        }

        override fun getInt(key: String, defValue: Int): Int =
            if (key == key()) (get() as? Int) ?: defValue else defValue

        @Suppress("UNCHECKED_CAST")
        override fun putLong(key: String, value: Long) {
            if (key == key()) (this@MirroredPreference as Preference<Long>).set(value)
        }

        override fun getLong(key: String, defValue: Long): Long =
            if (key == key()) (get() as? Long) ?: defValue else defValue

        @Suppress("UNCHECKED_CAST")
        override fun putFloat(key: String, value: Float) {
            if (key == key()) (this@MirroredPreference as Preference<Float>).set(value)
        }

        override fun getFloat(key: String, defValue: Float): Float =
            if (key == key()) (get() as? Float) ?: defValue else defValue

        @Suppress("UNCHECKED_CAST")
        override fun putBoolean(key: String, value: Boolean) {
            if (key == key()) (this@MirroredPreference as Preference<Boolean>).set(value)
        }

        override fun getBoolean(key: String, defValue: Boolean): Boolean =
            if (key == key()) (get() as? Boolean) ?: defValue else defValue
    }
}

fun <A, B> Preference<A>.mirroredTo(other: Preference<B>, convert: (A) -> B): Preference<A> =
    MirroredPreference(this, other, convert)
