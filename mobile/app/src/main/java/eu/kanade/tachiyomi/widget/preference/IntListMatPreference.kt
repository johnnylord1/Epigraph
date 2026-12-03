package eu.kanade.tachiyomi.widget.preference

import android.app.Activity
import android.content.Context
import android.util.AttributeSet
import androidx.core.content.edit
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import dev.icerock.moko.resources.StringResource
import yokai.util.lang.getString

class IntListMatPreference @JvmOverloads constructor(
    activity: Activity?,
    context: Context,
    attrs: AttributeSet? = null,
) :
    MatPreference(activity, context, attrs) {
    var entryValues: List<Int> = emptyList()
    var entryRange: IntRange
        get() = 0..0
        set(value) { entryValues = value.toList() }
    var entriesRes: Array<StringResource>
        get() = emptyArray()
        set(value) { entries = value.map { context.getString(it) } }
    private var defValue: Int = 0
    var entries: List<String> = emptyList()
    var customSelectedValue: Int? = null

    private fun persistedValue(): Int {
        val prefKey = key ?: return defValue
        return preferenceDataStore?.getInt(prefKey, defValue)
            ?: sharedPreferences?.getInt(prefKey, defValue)
            ?: defValue
    }

    override var customSummaryProvider: SummaryProvider<MatPreference>? = SummaryProvider<MatPreference> {
        val index = entryValues.indexOf(customSelectedValue ?: persistedValue())
        if (entries.isEmpty() || index == -1) {
            ""
        } else {
            entries[index]
        }
    }

    override fun onSetInitialValue(defaultValue: Any?) {
        super.onSetInitialValue(defaultValue)
        defValue = defaultValue?.toString()?.toIntOrNull() ?: defValue
    }

    override fun dialog(): MaterialAlertDialogBuilder {
        return super.dialog().apply {
            val default = entryValues.indexOf(customSelectedValue ?: persistedValue())
            setSingleChoiceItems(entries.toTypedArray(), default) { dialog, pos ->
                val value = entryValues[pos]
                if (key != null) {
                    if (preferenceDataStore != null) {
                        preferenceDataStore?.putInt(key, value)
                    } else {
                        sharedPreferences?.edit { putInt(key, value) }
                    }
                }
                callChangeListener(value)
                notifyChanged()
                dialog.dismiss()
            }
        }
    }
}
