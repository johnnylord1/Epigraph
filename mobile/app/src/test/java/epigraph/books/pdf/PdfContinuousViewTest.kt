package epigraph.books.pdf

import android.app.Activity
import android.app.Application
import android.os.Looper
import android.widget.FrameLayout
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.ConscryptMode

@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [34], qualifiers = "w1000dp-h1100dp-mdpi")
@ConscryptMode(ConscryptMode.Mode.OFF)
class PdfContinuousViewTest {
    @Test
    fun rotationKeepsTheSamePointUnderTheCenterWithoutRecordingARead() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val scope = MainScope()
        val aspects = FloatArray(20) { 1f }
        val renderer = object : PdfPageBitmapRenderer {
            override suspend fun renderPageBitmap(pageIndex: Int, maxDimension: Int) = null
            override suspend fun pageAspects() = aspects
            override suspend fun pagePixelWidth(pageIndex: Int) = 400
        }
        val settled = mutableListOf<Int>()
        val reported = mutableListOf<Int>()
        val column = PdfContinuousView(
            activity, scope, renderer, aspects, "width", 400, false, false,
            onPageChanged = { reported.add(it) }, onSettled = { page, _ -> settled.add(page) }, onLongPress = {}, firstPage = 7,
        )
        val frame = FrameLayout(activity)
        activity.setContentView(frame)
        frame.addView(column.root, 400, 900)
        val main = shadowOf(Looper.getMainLooper())
        main.idle()
        val list = frame.getChildAt(0) as android.view.ViewGroup
        val recycler = list.getChildAt(0) as RecyclerView
        // Put the centre one quarter of the way down page 8, below its gap.
        val layout = recycler.layoutManager as LinearLayoutManager
        layout.scrollToPositionWithOffset(7, 350 - layout.getTopDecorationHeight(layout.findViewByPosition(1)!!))
        main.idle()

        fun checkCenter() {
            val center = recycler.height / 2f
            val child = requireNotNull(recycler.findChildViewUnder(recycler.width / 2f, center))
            assertEquals(7, recycler.getChildAdapterPosition(child))
            assertEquals(child.height * 0.25f, center - child.top, 1f)
        }

        checkCenter()
        reported.clear()
        for ((width, height) in listOf(900 to 400, 400 to 900)) {
            column.root.layoutParams = FrameLayout.LayoutParams(width, height)
            main.idle()
            assertEquals(width, recycler.width)
            assertEquals(height, recycler.height)
            checkCenter()
        }
        assertEquals(emptyList<Int>(), settled)
        // The pages pass through other places while they are resized; none of those was read.
        assertEquals(emptyList<Int>(), reported)
        column.release()
        scope.cancel()
        activity.finish()
    }
}
