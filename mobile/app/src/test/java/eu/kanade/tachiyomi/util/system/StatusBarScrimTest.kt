package eu.kanade.tachiyomi.util.system

import android.app.Activity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.ConscryptMode

@RunWith(RobolectricTestRunner::class)
@ConscryptMode(ConscryptMode.Mode.OFF)
@Config(sdk = [35], application = android.app.Application::class)
class StatusBarScrimTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()

    @Test
    fun `a missing status bar hides the scrim instead of stretching it over the app`() {
        val scrim = View(activity).also { FrameLayout(activity).addView(it, ViewGroup.LayoutParams.MATCH_PARENT, 128) }

        scrim.fitStatusBarScrim(0)
        assertEquals(View.GONE, scrim.visibility)
        assertTrue("0 means fill the parent in a ConstraintLayout", scrim.layoutParams.height != 0)

        scrim.fitStatusBarScrim(96)
        assertEquals(View.VISIBLE, scrim.visibility)
        assertEquals(96, scrim.layoutParams.height)
    }

    @Test
    @Suppress("DEPRECATION")
    fun `content stays behind the bars in a window kept across recreate`() {
        activity.window.drawBehindSystemBars()
        val flags = View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        assertEquals(flags, activity.window.decorView.systemUiVisibility and flags)
    }
}
