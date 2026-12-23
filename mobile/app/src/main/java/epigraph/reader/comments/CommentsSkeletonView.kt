package epigraph.reader.comments

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Build
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import androidx.annotation.ColorInt
import androidx.core.graphics.ColorUtils
import kotlin.math.roundToInt

/**
 * Placeholder comments (avatar, name and one or two lines of text) shown while the source page
 * loads. The rows breathe slowly in place of a spinner and stay still when animations are off.
 */
internal class CommentsSkeletonView(context: Context) : View(context) {

    @ColorInt
    var color: Int = Color.GRAY
        set(value) {
            field = value
            invalidate()
        }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bar = RectF()
    private var pulse = 1f
    private val animator = ValueAnimator.ofFloat(1f, 0.45f).apply {
        duration = 900L
        repeatMode = ValueAnimator.REVERSE
        repeatCount = ValueAnimator.INFINITE
        interpolator = AccelerateDecelerateInterpolator()
        addUpdateListener {
            pulse = it.animatedValue as Float
            invalidate()
        }
    }

    override fun onVisibilityAggregated(isVisible: Boolean) {
        super.onVisibilityAggregated(isVisible)
        if (isVisible && animationsEnabled()) {
            if (!animator.isStarted) animator.start()
        } else {
            animator.cancel()
            pulse = 1f
        }
    }

    override fun onDetachedFromWindow() {
        animator.cancel()
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        val density = resources.displayMetrics.density
        paint.color = ColorUtils.setAlphaComponent(color, (Color.alpha(color) * pulse).roundToInt())
        val checkpoint = canvas.save()
        // Rows are laid out from the start edge; mirroring the canvas covers right-to-left.
        if (layoutDirection == LAYOUT_DIRECTION_RTL) canvas.scale(-1f, 1f, width / 2f, 0f)

        val left = paddingStart.toFloat()
        val right = width - paddingEnd.toFloat()
        val avatar = AVATAR_DP * density
        val line = LINE_DP * density
        val textLeft = left + avatar + 12f * density
        val textWidth = (right - textLeft).coerceAtLeast(0f)
        var top = paddingTop.toFloat()
        for (index in 0 until MAX_ROWS) {
            if (top + avatar > height - paddingBottom) break
            canvas.drawCircle(left + avatar / 2f, top + avatar / 2f, avatar / 2f, paint)
            var y = top + 3f * density
            ROWS[index % ROWS.size].forEachIndexed { position, fraction ->
                if (fraction > 0f) {
                    bar.set(textLeft, y, textLeft + textWidth * fraction, y + line)
                    canvas.drawRoundRect(bar, line / 2f, line / 2f, paint)
                }
                y += line + (if (position == 0) 13f else 8f) * density
            }
            top += ROW_STRIDE_DP * density
        }
        canvas.restoreToCount(checkpoint)
    }

    private fun animationsEnabled() =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || ValueAnimator.areAnimatorsEnabled()

    private companion object {
        const val AVATAR_DP = 32f
        const val LINE_DP = 9f
        const val ROW_STRIDE_DP = 84f
        const val MAX_ROWS = 6

        /** Name width, then each line of text, as fractions of the text column. */
        val ROWS = arrayOf(
            floatArrayOf(0.3f, 0.94f, 0.58f),
            floatArrayOf(0.22f, 0.76f, 0f),
            floatArrayOf(0.36f, 0.88f, 0.7f),
            floatArrayOf(0.26f, 0.64f, 0f),
        )
    }
}
