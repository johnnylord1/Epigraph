package eu.kanade.tachiyomi.util.system

import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.Window
import androidx.core.view.WindowCompat
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import eu.kanade.tachiyomi.R

/**
 * The colour behind the status bar.
 *
 * Android 15+ ignores [Window.setStatusBarColor] for apps targeting API 35+ (edge-to-edge is
 * enforced), so scrolled content showed through the clock and icons. There the colour is drawn by
 * the scrim view registered with [registerStatusBarScrim]; older versions keep the window colour.
 */
@Suppress("DEPRECATION")
var Window.statusBarTint: Int
    get() = statusBarScrim()?.let { (it.background as? ColorDrawable)?.color ?: Color.TRANSPARENT }
        ?: statusBarColor
    set(value) {
        val scrim = statusBarScrim()
        if (scrim == null) {
            statusBarColor = value
        } else if ((scrim.background as? ColorDrawable)?.color != value) {
            scrim.setBackgroundColor(value)
        }
    }

/** Makes [scrim], a view covering the status bar area, draw [statusBarTint] on Android 15+. */
fun Window.registerStatusBarScrim(scrim: View) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
        decorView.setTag(R.id.status_bar_scrim, scrim)
    }
}

/**
 * Sizes this scrim to the status bar. With no status bar to cover (split screen, or insets the
 * window already consumed) it hides: a height of 0 inside a ConstraintLayout means "fill the
 * parent", which painted the whole app over.
 */
fun View.fitStatusBarScrim(statusBarHeight: Int) {
    isVisible = statusBarHeight > 0
    if (statusBarHeight > 0) {
        updateLayoutParams<ViewGroup.LayoutParams> { height = statusBarHeight }
    }
}

/**
 * Lays the content out behind the system bars, also after [android.app.Activity.recreate].
 *
 * Android 15 enforces edge-to-edge and ignores `setDecorFitsSystemWindows`, but a window kept
 * across `recreate()` (a theme change) goes back to padding the content away from the bars. The
 * legacy layout flags are still honoured there and turn that padding off.
 */
@Suppress("DEPRECATION")
fun Window.drawBehindSystemBars() {
    WindowCompat.setDecorFitsSystemWindows(this, false)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
        decorView.systemUiVisibility = decorView.systemUiVisibility or
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }
}

private fun Window.statusBarScrim(): View? = decorView.getTag(R.id.status_bar_scrim) as? View
