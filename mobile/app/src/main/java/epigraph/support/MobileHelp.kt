package epigraph.support

import android.content.Context
import dev.icerock.moko.resources.StringResource
import eu.kanade.tachiyomi.data.updater.GITHUB_REPO
import eu.kanade.tachiyomi.util.system.materialAlertDialog
import eu.kanade.tachiyomi.util.view.setMessage
import eu.kanade.tachiyomi.util.view.setTitle
import yokai.i18n.MR

internal object MobileHelp {
    private val projectUrl = "https://github.com/$GITHUB_REPO"

    val supportUrl = "$projectUrl/issues"
    val dataMigrationUrl = "$projectUrl/tree/main/mobile#android-identity-and-migration"
}

internal fun Context.showHelpDialog(title: StringResource, message: StringResource) {
    materialAlertDialog()
        .setTitle(title)
        .setMessage(message)
        .setPositiveButton(android.R.string.ok, null)
        .show()
}

internal fun Context.showSourceMigrationGuide() {
    showHelpDialog(MR.strings.source_migration_guide, MR.strings.source_migration_guide_info)
}
