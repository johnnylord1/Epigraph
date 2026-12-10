package epigraph.reader.comments

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.text.TextUtils
import android.util.TypedValue
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.ColorInt
import androidx.core.graphics.ColorUtils
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.core.widget.TextViewCompat
import androidx.webkit.ProfileStore
import androidx.webkit.SafeBrowsingResponseCompat
import androidx.webkit.WebResourceErrorCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.button.MaterialButton
import epigraph.novel.reader.security.NovelHtmlSanitizer
import epigraph.novel.reader.security.NovelRemoteImageBroker
import epigraph.reader.settings.ReaderThemeColors
import eu.kanade.tachiyomi.R
import eu.kanade.tachiyomi.util.system.dpToPx
import java.io.ByteArrayInputStream
import java.util.UUID
import yokai.i18n.MR
import yokai.util.lang.getString

/**
 * A source comments page isolated from the reader's WebView and other app web sessions.
 *
 * Presentation follows the reader sheet: a drag handle and a quiet header on the reader surface,
 * placeholder comments while the source loads, and a centred message when it cannot. When the
 * site keeps a different scheme from the reader (a dark-only site in a light reader), the panel
 * takes on the site colour through [onSurfaceChange] so the discussion is not framed in a box.
 * Only the handle and header drag the sheet; the page below scrolls on its own.
 */
internal class ReaderCommentsPanel(
    context: Context,
    private val colors: ReaderThemeColors,
    private val onSurfaceChange: (Int) -> Unit,
    private val onCommentCount: (Int) -> Unit,
    private val onRetry: () -> Unit,
    private val onClose: () -> Unit,
) : LinearLayout(context) {

    private val profileName = "epigraph-comments-${UUID.randomUUID()}"
    private val previewImages = NovelRemoteImageBroker()
    private val darkSurface = isDark(colors.surface)
    private val darkening = darkSurface && WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)
    private val positionerScript = CommentsSectionPositioner.script(
        darkSurface,
        darkening,
        context.getString(MR.strings.comments_write),
    )

    private val handle = GradientDrawable().apply { cornerRadius = 2.dpToPx.toFloat() }
    private val badgeBackground = GradientDrawable().apply { shape = GradientDrawable.OVAL }
    private val badge = ImageView(context)
    private val title = TextView(context)
    private val subtitle = TextView(context)
    private val closeButton = ImageButton(context)
    private val divider = View(context)
    private val notice = TextView(context)
    private val skeleton = CommentsSkeletonView(context)
    private val statusGroup = LinearLayout(context)
    private val statusIcon = ImageView(context)
    private val statusText = TextView(context)
    private val retryButton = MaterialButton(context, null, androidx.appcompat.R.attr.borderlessButtonStyle)
    private var chrome: ReaderThemeColors? = null

    private var commentsWebView: WebView? = null
    private var isDestroyed = false
    private var pageLoadFailed = false
    private var pageFinished = false
    private var fallbackShown = false
    private var locating = false
    private var locateGeneration = 0
    private var locateAttempts = 0
    private var attemptsSinceFinish = 0
    private var countProbeStarted = false

    var canEmbed: Boolean = false
        private set

    init {
        orientation = VERTICAL
        setBackgroundColor(Color.TRANSPARENT)
        addView(createHandle())
        addView(createHeader(), LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        addView(divider, LayoutParams(LayoutParams.MATCH_PARENT, 1.dpToPx))
        addView(createNotice(), LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))

        val content = FrameLayout(context)
        addView(content, LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f))
        content.addView(
            createSkeleton(),
            FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT),
        )
        content.addView(
            createStatus(),
            FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT),
        )
        setSubtitle(null)
        applyChrome(colors)

        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            showMessage(MR.strings.comments_secure_view_unavailable, retry = false)
        } else {
            var webView: WebView? = null
            try {
                ProfileStore.getInstance().getOrCreateProfile(profileName)
                // Sites read the reader's scheme through prefers-color-scheme, so pages that offer
                // both schemes open in the one that matches the surface around them.
                webView = WebView(
                    ContextThemeWrapper(
                        context,
                        if (darkSurface) {
                            R.style.ThemeOverlay_Epigraph_CommentsPage_Dark
                        } else {
                            R.style.ThemeOverlay_Epigraph_CommentsPage_Light
                        },
                    ),
                )
                // This must precede settings, clients, attachment, and navigation.
                WebViewCompat.setProfile(webView, profileName)
                webView.visibility = View.INVISIBLE
                configure(webView)
                commentsWebView = webView
                content.addView(
                    webView,
                    FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT),
                )
                canEmbed = true
                showLoading()
            } catch (_: Exception) {
                webView?.let { runCatching { it.destroy() } }
                runCatching { ProfileStore.getInstance().deleteProfile(profileName) }
                showMessage(MR.strings.comments_secure_view_unavailable, retry = false)
            }
        }
    }

    /**
     * Claims touches that land between the panel's controls (handle, header, loading rows). An
     * unclaimed touch falls through to the reader page, which collapses the sheet on its first
     * contact; claimed, it stays here, so dragging the handle or header moves the sheet. This is
     * not a click target, so it keeps out of accessibility.
     */
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean = true

    fun loadUrl(rawUrl: String?) {
        val url = CommentsPageTarget.normalize(rawUrl)?.let(MangaPlusCommentsTarget::normalize)
        val webView = commentsWebView
        if (!canEmbed || webView == null) return
        if (url == null) {
            showNoPage()
            return
        }
        setSubtitle(Uri.parse(url).host?.removePrefix("www."))
        countProbeStarted = false
        showLoading()
        webView.loadUrl(url)
    }

    /** Clears the previous result while the chapter's public page is resolved again. */
    fun showLoading() {
        if (isDestroyed) return
        pageLoadFailed = false
        commentsWebView?.visibility = View.INVISIBLE
        statusGroup.isVisible = false
        notice.isVisible = false
        skeleton.isVisible = true
    }

    fun showNoPage() = showMessage(MR.strings.comments_no_public_page, retry = false)

    fun showLoadFailed() {
        pageLoadFailed = true
        showMessage(MR.strings.comments_load_failed, retry = true)
    }

    /** Keeps the page and the centred message clear of the navigation bar and keyboard. */
    fun setBottomInset(bottom: Int) {
        updatePadding(bottom = bottom)
    }

    fun destroy() {
        if (isDestroyed) return
        isDestroyed = true
        previewImages.cancelAll()
        commentsWebView?.let { webView ->
            webView.stopLoading()
            webView.webViewClient = WebViewClient()
            webView.webChromeClient = WebChromeClient()
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
        commentsWebView = null
        runCatching { ProfileStore.getInstance().deleteProfile(profileName) }
    }

    private fun createHandle(): View = View(context).apply {
        background = handle
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        layoutParams = LayoutParams(32.dpToPx, 4.dpToPx).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            topMargin = 10.dpToPx
        }
    }

    private fun createHeader(): View {
        val header = LinearLayout(context).apply {
            orientation = HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = 64.dpToPx
            setPaddingRelative(16.dpToPx, 4.dpToPx, 8.dpToPx, 8.dpToPx)
        }
        badge.apply {
            setImageResource(R.drawable.ic_comments_24dp)
            scaleType = ImageView.ScaleType.CENTER
            background = badgeBackground
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        header.addView(badge, LayoutParams(40.dpToPx, 40.dpToPx).apply { marginEnd = 12.dpToPx })
        val titles = LinearLayout(context).apply {
            orientation = VERTICAL
            gravity = Gravity.CENTER_VERTICAL
        }
        title.apply {
            TextViewCompat.setTextAppearance(this, R.style.TextAppearance_Epigraph_TitleM)
            text = context.getString(MR.strings.comments)
            isSingleLine = true
            ellipsize = TextUtils.TruncateAt.END
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isAccessibilityHeading = true
        }
        titles.addView(title)
        subtitle.apply {
            TextViewCompat.setTextAppearance(this, R.style.TextAppearance_Epigraph_Caption)
            isSingleLine = true
            ellipsize = TextUtils.TruncateAt.END
        }
        titles.addView(subtitle)
        header.addView(titles, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        closeButton.apply {
            setImageResource(R.drawable.ic_close_24dp)
            background = borderlessRipple()
            contentDescription = context.getString(MR.strings.comments_close)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) tooltipText = contentDescription
            setOnClickListener { onClose() }
        }
        header.addView(closeButton, LayoutParams(48.dpToPx, 48.dpToPx))
        return header
    }

    /** One quiet line, shown only when the whole page stands in for an unrecognised discussion. */
    private fun createNotice(): View = notice.apply {
        TextViewCompat.setTextAppearance(this, R.style.TextAppearance_Epigraph_Caption)
        text = context.getString(MR.strings.comments_not_located)
        setPadding(16.dpToPx, 12.dpToPx, 16.dpToPx, 12.dpToPx)
        isVisible = false
    }

    private fun createSkeleton(): View = skeleton.apply {
        setPadding(16.dpToPx, 12.dpToPx, 16.dpToPx, 0)
        contentDescription = context.getString(MR.strings.comments_page_loading)
        isVisible = false
    }

    private fun createStatus(): View {
        statusGroup.apply {
            orientation = VERTICAL
            gravity = Gravity.CENTER
            setPadding(40.dpToPx, 24.dpToPx, 40.dpToPx, 56.dpToPx)
            isVisible = false
        }
        statusIcon.apply {
            setImageResource(R.drawable.ic_comments_24dp)
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        statusGroup.addView(statusIcon, LayoutParams(36.dpToPx, 36.dpToPx))
        statusText.apply {
            TextViewCompat.setTextAppearance(this, R.style.TextAppearance_Epigraph_BodyS)
            gravity = Gravity.CENTER
        }
        statusGroup.addView(
            statusText,
            LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
                topMargin = 14.dpToPx
            },
        )
        retryButton.apply {
            text = context.getString(MR.strings.retry)
            isAllCaps = false
            setOnClickListener {
                showLoading()
                onRetry()
            }
        }
        statusGroup.addView(
            retryButton,
            LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
                topMargin = 6.dpToPx
            },
        )
        return statusGroup
    }

    /** Colours every part of the panel for [palette]; the sheet behind it follows through the callback. */
    private fun applyChrome(palette: ReaderThemeColors) {
        if (palette == chrome) return
        chrome = palette
        handle.setColor(ColorUtils.setAlphaComponent(palette.foreground, 64))
        badgeBackground.setColor(ColorUtils.setAlphaComponent(palette.foreground, 22))
        badge.imageTintList = ColorStateList.valueOf(palette.foreground)
        divider.setBackgroundColor(ColorUtils.setAlphaComponent(palette.foreground, 32))
        title.setTextColor(palette.foreground)
        subtitle.setTextColor(palette.mutedForeground)
        notice.setTextColor(palette.mutedForeground)
        closeButton.imageTintList = ColorStateList.valueOf(palette.mutedForeground)
        skeleton.color = ColorUtils.setAlphaComponent(palette.foreground, 24)
        statusIcon.imageTintList = ColorStateList.valueOf(ColorUtils.setAlphaComponent(palette.foreground, 96))
        statusText.setTextColor(palette.mutedForeground)
        retryButton.setTextColor(palette.accent)
        retryButton.rippleColor = ColorStateList.valueOf(ColorUtils.setAlphaComponent(palette.accent, 40))
        commentsWebView?.setBackgroundColor(palette.surface)
        onSurfaceChange(palette.surface)
    }

    /** The reader palette moved onto a page colour, keeping the reader's accent. */
    private fun paletteFor(@ColorInt surface: Int): ReaderThemeColors {
        val foreground = if (ColorUtils.calculateLuminance(surface) > 0.48) Color.BLACK else Color.WHITE
        return ReaderThemeColors(surface, foreground, colors.accent)
    }

    private fun setSubtitle(host: String?) {
        // The chapter is already named in the reader toolbar above the sheet; the site is what
        // tells the reader whose discussion this is.
        subtitle.text = host?.takeIf { it.isNotBlank() }
        subtitle.isVisible = !subtitle.text.isNullOrEmpty()
    }

    private fun borderlessRipple() = TypedValue().let { value ->
        context.theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, value, true)
        androidx.core.content.ContextCompat.getDrawable(context, value.resourceId)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configure(webView: WebView) {
        // Paint the reader surface until the source draws, instead of a white flash.
        webView.setBackgroundColor(chrome?.surface ?: colors.surface)
        // The handle and header drag the sheet; marking the page as the sheet's scrolling child
        // keeps BottomSheetBehavior from stealing vertical drags meant for the page.
        webView.isNestedScrollingEnabled = true
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) safeBrowsingEnabled = true
        }
        if (darkening) {
            // Light-only sites follow a dark reader theme; sites with their own dark style keep it.
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, true)
        }
        webView.webViewClient = object : WebViewClientCompat() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val allowed = CommentsPageTarget.normalize(request.url.toString()) != null
                if (!allowed && request.isForMainFrame) showLoadFailed()
                return !allowed
            }

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url.toString()
                if (url.startsWith(CommentsMediaEnhancer.PREVIEW_PREFIX)) {
                    val encoded = url.removePrefix(CommentsMediaEnhancer.PREVIEW_PREFIX)
                    val image = if (request.isForMainFrame) {
                        null
                    } else {
                        previewImages.load("${NovelHtmlSanitizer.REMOTE_IMAGE_SCHEME}://$encoded")
                    }
                    return if (image == null) {
                        blockedResource()
                    } else {
                        WebResourceResponse(image.mimeType, null, ByteArrayInputStream(image.bytes))
                    }
                }
                return if (CommentsPageTarget.normalize(url) == null) blockedResource() else null
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                locateGeneration += 1
                locating = false
                pageFinished = false
                fallbackShown = false
                if (CommentsPageTarget.normalize(url) == null) {
                    view.stopLoading()
                    showLoadFailed()
                } else {
                    showLoading()
                }
            }

            override fun onPageCommitVisible(view: WebView, url: String) {
                // Look for the discussion as soon as the page paints: once it is found the page
                // is shown without waiting for the chapter's images to finish loading.
                if (!isDestroyed && !pageLoadFailed && CommentsPageTarget.normalize(url) != null) {
                    startLocatingComments(view)
                    startReadingCommentCount(view, url)
                }
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (!isDestroyed && !pageLoadFailed && view.url == url && CommentsPageTarget.normalize(url) != null) {
                    // Discussions rendered after load get a short grace before the page fallback.
                    pageFinished = true
                    startLocatingComments(view)
                    startReadingCommentCount(view, url)
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (commentsWebView === view) {
                    commentsWebView = null
                    canEmbed = false
                    (view.parent as? ViewGroup)?.removeView(view)
                    view.destroy()
                    showMessage(MR.strings.comments_load_failed, retry = false)
                }
                return true
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceErrorCompat,
            ) {
                if (request.isForMainFrame) showLoadFailed()
            }

            override fun onSafeBrowsingHit(
                view: WebView,
                request: WebResourceRequest,
                threatType: Int,
                response: SafeBrowsingResponseCompat,
            ) {
                response.backToSafety(true)
                showLoadFailed()
            }

            override fun onReceivedSslError(
                view: WebView,
                handler: SslErrorHandler,
                error: android.net.http.SslError,
            ) {
                handler.cancel()
                showLoadFailed()
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) = request.deny()

            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: android.os.Message,
            ): Boolean = false

            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                filePathCallback.onReceiveValue(null)
                return true
            }
        }
    }

    private fun blockedResource() = WebResourceResponse(
        "text/plain",
        "utf-8",
        ByteArrayInputStream(ByteArray(0)),
    )

    private fun revealPage(view: WebView, wholePage: Boolean) {
        if (isDestroyed || pageLoadFailed || commentsWebView !== view) return
        statusGroup.isVisible = false
        skeleton.isVisible = false
        notice.isVisible = wholePage
        view.visibility = View.VISIBLE
    }

    private fun startLocatingComments(view: WebView) {
        if (locating) return
        locating = true
        locateAttempts = 0
        attemptsSinceFinish = 0
        locateComments(view, locateGeneration)
    }

    private fun startReadingCommentCount(view: WebView, url: String) {
        if (countProbeStarted || view.url != url) return
        // Read the chapter's first document. Links followed inside the panel can lead elsewhere.
        countProbeStarted = true
        readCommentCount(view, url, locateGeneration, attemptsRemaining = 30)
    }

    private fun readCommentCount(
        view: WebView,
        url: String,
        generation: Int,
        attemptsRemaining: Int,
        previousCount: Int? = null,
    ) {
        fun isCurrentPage() = !isDestroyed && !pageLoadFailed && commentsWebView === view &&
            generation == locateGeneration && view.url == url

        if (!isCurrentPage()) return
        view.evaluateJavascript(CommentsCount.script) { result ->
            if (!isCurrentPage()) return@evaluateJavascript
            val count = CommentsCount.parse(result) ?: previousCount
            if (count != null && count != previousCount) {
                onCommentCount(count)
            }
            if (attemptsRemaining > 1) {
                view.postDelayed({ readCommentCount(view, url, generation, attemptsRemaining - 1, count) }, 1_000)
            }
        }
    }

    private fun locateComments(view: WebView, generation: Int) {
        view.evaluateJavascript(positionerScript) { result ->
            if (isDestroyed || generation != locateGeneration || commentsWebView !== view) {
                return@evaluateJavascript
            }
            val located = CommentsSectionPositioner.parse(result)
            if (located != null) {
                locating = false
                applyChrome(located.pageSurface?.let(::paletteFor) ?: colors)
                revealPage(view, wholePage = false)
                return@evaluateJavascript
            }
            locateAttempts += 1
            if (pageFinished) attemptsSinceFinish += 1
            val graceOver = attemptsSinceFinish >= CommentsSectionPositioner.GRACE_ATTEMPTS
            if (!fallbackShown && (graceOver || locateAttempts >= CommentsSectionPositioner.FALLBACK_ATTEMPTS)) {
                // No recognisable discussion: the whole page stays browsable, with a note saying so.
                fallbackShown = true
                applyChrome(colors)
                revealPage(view, wholePage = true)
            }
            if (graceOver || locateAttempts >= CommentsSectionPositioner.MAX_ATTEMPTS) {
                locating = false
                return@evaluateJavascript
            }
            view.postDelayed(
                { if (!isDestroyed && generation == locateGeneration) locateComments(view, generation) },
                CommentsSectionPositioner.RETRY_DELAY_MS,
            )
        }
    }

    private fun showMessage(resource: dev.icerock.moko.resources.StringResource, retry: Boolean) {
        if (isDestroyed) return
        commentsWebView?.visibility = View.INVISIBLE
        skeleton.isVisible = false
        notice.isVisible = false
        applyChrome(colors)
        statusText.text = context.getString(resource)
        retryButton.isVisible = retry
        statusGroup.isVisible = true
    }

    private companion object {
        fun isDark(@ColorInt color: Int) = ColorUtils.calculateLuminance(color) < 0.4
    }
}
