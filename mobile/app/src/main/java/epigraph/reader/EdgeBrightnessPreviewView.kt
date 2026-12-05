package epigraph.reader

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.View
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.R as MaterialR
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import yokai.i18n.MR
import yokai.util.lang.getString

/** Small, theme-aware diagram of the configured touch zone and its full brightness travel. */
class EdgeBrightnessPreviewView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : View(context, attrs) {
    var config: EdgeBrightnessConfig = EdgeBrightnessConfig()
        private set
    var progressDockedOnSelectedEdge: Boolean = false
        set(value) {
            field = value
            invalidate()
        }
    var progressDockedOnSelectedEdgeResolver: (() -> Boolean)? = null
        set(value) {
            field = value
            refresh(config)
        }

    private var simulatedBrightness: Int? = null
    private var dragStartY = 0f
    private var dragStartBrightness = 0
    private var phoneScreenBounds: EdgeBrightnessRect? = null

    private val density = resources.displayMetrics.density
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG)

    init {
        contentDescription = context.getString(MR.strings.edge_brightness_preview_caption)
    }

    fun refresh(value: EdgeBrightnessConfig) {
        config = value
        progressDockedOnSelectedEdge = progressDockedOnSelectedEdgeResolver?.invoke() ?: progressDockedOnSelectedEdge
        invalidate()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                val bounds = phoneScreenBounds ?: return false
                if (!EdgeBrightnessPreviewInteraction.isTouchInsideScreen(event.x, event.y, bounds)) return false
                parent?.requestDisallowInterceptTouchEvent(true)
                dragStartY = event.y
                dragStartBrightness = simulatedBrightness ?: 50
                simulatedBrightness = dragStartBrightness
                invalidate()
                return true
            }
            MotionEvent.ACTION_MOVE -> {
                if (simulatedBrightness == null) return false
                val screenHeight = phoneScreenBounds?.let { (it.bottom - it.top).roundToInt() } ?: return false
                simulatedBrightness = EdgeBrightnessPreviewInteraction.valueAfterDrag(
                    config,
                    dragStartBrightness,
                    event.y - dragStartY,
                    screenHeight,
                )
                invalidate()
                return true
            }
            MotionEvent.ACTION_UP,
            MotionEvent.ACTION_CANCEL,
            -> {
                if (simulatedBrightness == null) return false
                simulatedBrightness = null
                parent?.requestDisallowInterceptTouchEvent(false)
                invalidate()
                return true
            }
        }
        return simulatedBrightness != null
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val desiredWidth = (240f * density).roundToInt()
        val desiredHeight = (112f * density).roundToInt()
        setMeasuredDimension(
            resolveSize(desiredWidth, widthMeasureSpec),
            resolveSize(desiredHeight, heightMeasureSpec),
        )
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0) return

        val fg = resolveColor(android.R.attr.textColorPrimary, 0xffe8e8e8.toInt())
        val accent = resolveColor(androidx.appcompat.R.attr.colorPrimary, 0xffb388ff.toInt())
        val surface = resolveColor(MaterialR.attr.colorSurfaceVariant, 0xff222029.toInt())

        val pad = 8f * density
        // Subtle rounded card background
        fillPaint.color = surface
        fillPaint.alpha = 90
        canvas.drawRoundRect(0f, 0f, width.toFloat(), height.toFloat(), 12f * density, 12f * density, fillPaint)

        val phoneH = (height - 2f * pad).coerceAtLeast(36f * density)
        val phoneW = min(phoneH * 0.48f, width * 0.22f).coerceAtLeast(28f * density)
        val phoneLeft = pad + 4f * density
        val phoneTop = (height - phoneH) / 2f
        val phoneRight = phoneLeft + phoneW
        val phoneBottom = phoneTop + phoneH
        val phoneRadius = 7f * density
        phoneScreenBounds = EdgeBrightnessRect(phoneLeft, phoneTop, phoneRight, phoneBottom)

        // Phone screen background & frame
        fillPaint.color = fg
        fillPaint.alpha = 14
        canvas.drawRoundRect(phoneLeft, phoneTop, phoneRight, phoneBottom, phoneRadius, phoneRadius, fillPaint)
        simulatedBrightness?.let { value ->
            fillPaint.color = if (value < 0) 0xff000000.toInt() else 0xffffffff.toInt()
            fillPaint.alpha = if (value < 0) (abs(value) * 1.5f).roundToInt().coerceIn(0, 140) else (value * 0.7f).roundToInt().coerceIn(0, 120)
            canvas.drawRoundRect(phoneLeft, phoneTop, phoneRight, phoneBottom, phoneRadius, phoneRadius, fillPaint)
            val badge = if (value >= 0) "+$value%" else "$value%"
            textPaint.isFakeBoldText = true
            textPaint.textSize = 10f * density
            val textWidth = textPaint.measureText(badge)
            val pillW = textWidth + 8f * density
            val pillH = 18f * density
            val pillLeft = (phoneLeft + phoneRight - pillW) / 2f
            val pillTop = (phoneTop + phoneBottom - pillH) / 2f
            fillPaint.color = 0xcc14131a.toInt()
            canvas.drawRoundRect(pillLeft, pillTop, pillLeft + pillW, pillTop + pillH, 6f * density, 6f * density, fillPaint)
            textPaint.color = 0xffffffff.toInt()
            textPaint.alpha = 255
            canvas.drawText(badge, pillLeft + 4f * density, pillTop + 12.5f * density, textPaint)
        }
        strokePaint.color = fg
        strokePaint.alpha = 110
        strokePaint.strokeWidth = 1.4f * density
        canvas.drawRoundRect(phoneLeft, phoneTop, phoneRight, phoneBottom, phoneRadius, phoneRadius, strokePaint)

        // Subtle status bar & gesture bar safe-inset guides inside the miniature screen
        val virtualW = 360
        val virtualH = 800
        val topInset = 28
        val bottomInset = 20
        val scaleX = phoneW / virtualW.toFloat()
        val scaleY = phoneH / virtualH.toFloat()

        strokePaint.alpha = 45
        strokePaint.strokeWidth = 1f * density
        val safeTopY = phoneTop + topInset * scaleY
        val safeBottomY = phoneBottom - bottomInset * scaleY
        canvas.drawLine(phoneLeft + 3f * density, safeTopY, phoneRight - 3f * density, safeTopY, strokePaint)
        canvas.drawLine(phoneLeft + 3f * density, safeBottomY, phoneRight - 3f * density, safeBottomY, strokePaint)

        // Active touch zone computed from the exact shared gesture geometry
        val geometry = config.geometry(virtualW, virtualH, density = 1f, topInset = topInset, bottomInset = bottomInset)
        val zoneLeft = phoneLeft + (if (geometry.side == 0) 0f else geometry.right * scaleX)
        val zoneRight = phoneLeft + (if (geometry.side == 0) geometry.left * scaleX else virtualW * scaleX)
        val zoneTop = phoneTop + geometry.verticalRange.start * scaleY
        val zoneBottom = phoneTop + geometry.verticalRange.endInclusive * scaleY

        val save = canvas.save()
        canvas.clipRect(phoneLeft + 1f, phoneTop + 1f, phoneRight - 1f, phoneBottom - 1f)
        fillPaint.color = accent
        fillPaint.alpha = 115
        canvas.drawRect(min(zoneLeft, zoneRight), zoneTop, max(zoneLeft, zoneRight), zoneBottom, fillPaint)
        strokePaint.color = accent
        strokePaint.alpha = 235
        strokePaint.strokeWidth = 1.5f * density
        canvas.drawRect(min(zoneLeft, zoneRight), zoneTop, max(zoneLeft, zoneRight), zoneBottom, strokePaint)

        if (progressDockedOnSelectedEdge) {
            val px = if (geometry.side == 0) phoneLeft + 2.5f * density else phoneRight - 2.5f * density
            strokePaint.color = fg
            strokePaint.alpha = 200
            strokePaint.strokeWidth = 2f * density
            canvas.drawLine(px, phoneTop + phoneH * 0.2f, px, phoneTop + phoneH * 0.8f, strokePaint)
        }
        canvas.restoreToCount(save)

        // Vertical brightness travel / reach indicator beside the miniature phone
        val railX = phoneRight + 14f * density
        strokePaint.color = fg
        strokePaint.alpha = 55
        strokePaint.strokeWidth = 2f * density
        canvas.drawLine(railX, phoneTop, railX, phoneBottom, strokePaint)

        val range = config.rangePercent.coerceIn(25, 150)
        val travelFraction = (range / 100f).coerceAtMost(1f)
        val travelH = phoneH * travelFraction
        val travelTop = phoneTop + (phoneH - travelH) / 2f
        val travelBottom = travelTop + travelH
        strokePaint.color = accent
        strokePaint.alpha = 235
        strokePaint.strokeWidth = 2.6f * density
        canvas.drawLine(railX, travelTop, railX, travelBottom, strokePaint)
        val capHalf = 4f * density
        canvas.drawLine(railX - capHalf, travelTop, railX + capHalf, travelTop, strokePaint)
        canvas.drawLine(railX - capHalf, travelBottom, railX + capHalf, travelBottom, strokePaint)

        // Readable live summary next to the diagram
        val textX = railX + 14f * density
        val sideLabel = context.getString(if (geometry.side == 0) MR.strings.edge_brightness_left else MR.strings.edge_brightness_right)
        val posLabel = context.getString(
            when (config.verticalPosition.coerceIn(0, 2)) {
                0 -> MR.strings.edge_brightness_top
                2 -> MR.strings.edge_brightness_bottom
                else -> MR.strings.edge_brightness_center
            },
        )
        val widthPct = config.widthPercent.coerceIn(50, 250)
        val heightPct = config.heightPercent.coerceIn(30, 100)
        val line1 = "$sideLabel · $widthPct% × $heightPct% · $posLabel"
        val reachValue = if (range > 100) context.getString(MR.strings.edge_brightness_preview_long_travel, range) else "$range%"
        val line2 = "${context.getString(MR.strings.edge_brightness_range)}: $reachValue"
        val line3 = context.getString(MR.strings.edge_brightness_preview_caption)
        val overlapNote = if (progressDockedOnSelectedEdge) context.getString(MR.strings.edge_brightness_preview_progress_overlap) else null

        textPaint.isFakeBoldText = true
        textPaint.textSize = 13f * density
        textPaint.color = fg
        textPaint.alpha = 235
        canvas.drawText(line1, textX, phoneTop + 22f * density, textPaint)

        textPaint.isFakeBoldText = false
        textPaint.textSize = 12f * density
        textPaint.color = accent
        textPaint.alpha = 240
        canvas.drawText(line2, textX, phoneTop + 44f * density, textPaint)

        textPaint.textSize = 11f * density
        textPaint.color = fg
        textPaint.alpha = 155
        canvas.drawText(line3, textX, phoneBottom - 6f * density, textPaint)
        overlapNote?.let {
            textPaint.textSize = 10f * density
            textPaint.color = fg
            textPaint.alpha = 190
            canvas.drawText(it, textX, phoneBottom - 21f * density, textPaint)
        }
    }

    private fun resolveColor(attr: Int, fallback: Int): Int {
        val out = android.util.TypedValue()
        return if (context.theme.resolveAttribute(attr, out, true)) {
            if (out.resourceId != 0) runCatching { resources.getColor(out.resourceId, context.theme) }.getOrDefault(out.data) else out.data
        } else {
            fallback
        }
    }
}

/** Pure interaction math for the mini preview; it never receives or writes a reader preference. */
object EdgeBrightnessPreviewInteraction {
    fun progressDockedOnSelectedEdge(progressEnabled: Boolean, dockLeft: Boolean, selectedSide: Int): Boolean =
        progressEnabled && dockLeft == (selectedSide.coerceIn(0, 1) == 0)

    fun isTouchInsideScreen(x: Float, y: Float, bounds: EdgeBrightnessRect): Boolean = bounds.contains(x, y)

    fun valueAfterDrag(config: EdgeBrightnessConfig, anchor: Int, dy: Float, screenHeight: Int): Int =
        config.applyDelta(anchor, config.valueDelta(dy, screenHeight))
}

/** Pixel-accurate, non-interactive reader overlay. Its host updates the panel clipping edge. */
class EdgeBrightnessZoneOverlay(context: Context) : View(context) {
    var config: EdgeBrightnessConfig = EdgeBrightnessConfig()
        private set
    var clipTop: Float = Float.MAX_VALUE
        set(value) {
            field = value
            invalidate()
        }
    var progressBounds: EdgeBrightnessRect? = null
        set(value) {
            field = value
            invalidate()
        }

    private val density = resources.displayMetrics.density
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

    init {
        isClickable = false
        isFocusable = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    fun update(value: EdgeBrightnessConfig, panelTop: Float, progress: EdgeBrightnessRect? = null) {
        config = value
        clipTop = panelTop
        progressBounds = progress
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0) return

        val accent = resolveColor(androidx.appcompat.R.attr.colorPrimary, 0xffb388ff.toInt())
        val insets = ViewCompat.getRootWindowInsets(this)?.getInsets(
            WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
        )
        val geometry = config.geometry(width, height, density, insets?.top ?: 0, insets?.bottom ?: 0)
        val save = canvas.save()
        canvas.clipRect(0f, 0f, width.toFloat(), clipTop.coerceIn(0f, height.toFloat()))

        val left = if (geometry.side == 0) 0f else geometry.right
        val right = if (geometry.side == 0) geometry.left else width.toFloat()
        val top = geometry.verticalRange.start
        val bottom = geometry.verticalRange.endInclusive

        // Active strip fill + crisp accent border (visible on both light and dark pages)
        fillPaint.color = accent
        fillPaint.alpha = 88
        canvas.drawRect(left, top, right, bottom, fillPaint)

        strokePaint.color = accent
        strokePaint.alpha = 235
        strokePaint.strokeWidth = 2f * density
        canvas.drawRect(left + 1f, top + 1f, right - 1f, bottom - 1f, strokePaint)

        // Vertical travel rail alongside the active strip
        val railX = if (geometry.side == 0) right + 6f * density else left - 6f * density
        val half = config.travelSpanPx(height) / 2f
        val railTop = (height / 2f - half).coerceAtLeast((insets?.top ?: 0).toFloat())
        val railBottom = (height / 2f + half).coerceAtMost(height.toFloat() - (insets?.bottom ?: 0))
        strokePaint.strokeWidth = 2.5f * density
        canvas.drawLine(railX, railTop, railX, railBottom, strokePaint)
        val cap = 5f * density
        canvas.drawLine(railX - cap, railTop, railX + cap, railTop, strokePaint)
        canvas.drawLine(railX - cap, railBottom, railX + cap, railBottom, strokePaint)

        progressBounds?.let { bounds ->
            if (bounds.left <= right && bounds.right >= left) {
                fillPaint.color = 0x88ffffff.toInt()
                canvas.drawRect(bounds.left, bounds.top, bounds.right, bounds.bottom, fillPaint)
            }
        }
        canvas.restoreToCount(save)
    }

    private fun resolveColor(attr: Int, fallback: Int): Int {
        val out = android.util.TypedValue()
        return if (context.theme.resolveAttribute(attr, out, true)) {
            if (out.resourceId != 0) runCatching { resources.getColor(out.resourceId, context.theme) }.getOrDefault(out.data) else out.data
        } else {
            fallback
        }
    }
}
