package eu.kanade.tachiyomi.ui.library

import yokai.presentation.theme.ReducedMotion
import yokai.presentation.component.setSegmentedSwitchActionView
import yokai.util.koin.get
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Build
import android.os.Bundle
import android.database.Cursor
import android.net.Uri
import android.provider.OpenableColumns
import android.os.Parcelable
import android.util.TypedValue
import android.view.GestureDetector
import android.view.Gravity
import android.view.LayoutInflater
import android.view.Menu
import android.view.MenuInflater
import android.view.MenuItem
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewPropertyAnimator
import android.view.ViewTreeObserver
import android.view.inputmethod.InputMethodManager
import android.widget.ImageView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.view.ActionMode
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.HeartBroken
import androidx.coordinatorlayout.widget.CoordinatorLayout
import androidx.core.animation.doOnEnd
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type.ime
import androidx.core.view.WindowInsetsCompat.Type.systemBars
import androidx.core.view.isGone
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import androidx.core.view.marginTop
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.core.view.updatePaddingRelative
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.ItemTouchHelper
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.StaggeredGridLayoutManager
import com.bluelinelabs.conductor.ControllerChangeHandler
import com.bluelinelabs.conductor.ControllerChangeType
import com.bluelinelabs.conductor.RouterTransaction
import com.github.florent37.viewtooltip.ViewTooltip
import com.google.android.material.snackbar.BaseTransientBottomBar
import com.google.android.material.snackbar.Snackbar
import dev.icerock.moko.resources.StringResource
import eu.davidea.flexibleadapter.FlexibleAdapter
import eu.davidea.flexibleadapter.SelectableAdapter
import eu.davidea.flexibleadapter.items.IFlexible
import eu.davidea.flexibleadapter.items.IHeader
import eu.davidea.flexibleadapter.items.ISectionable
import com.google.android.material.R as materialR
import epigraph.support.showHelpDialog
import eu.kanade.tachiyomi.R
import eu.kanade.tachiyomi.core.preference.Preference
import eu.kanade.tachiyomi.data.database.models.Category
import eu.kanade.tachiyomi.data.database.models.LibraryManga
import eu.kanade.tachiyomi.data.library.LibraryUpdateJob
import eu.kanade.tachiyomi.data.notification.NotificationReceiver
import eu.kanade.tachiyomi.data.notification.Notifications
import eu.kanade.tachiyomi.data.preference.PreferencesHelper
import eu.kanade.tachiyomi.databinding.LibraryControllerBinding
import eu.kanade.tachiyomi.domain.manga.models.Manga
import eu.kanade.tachiyomi.source.LocalSource
import eu.kanade.tachiyomi.ui.base.MaterialMenuSheet
import eu.kanade.tachiyomi.ui.base.MiniSearchView
import eu.kanade.tachiyomi.ui.base.controller.BaseCoroutineController
import eu.kanade.tachiyomi.ui.base.controller.CoverExpandChangeHandler
import eu.kanade.tachiyomi.ui.category.CategoryController
import eu.kanade.tachiyomi.ui.category.ManageCategoryDialog
import eu.kanade.tachiyomi.ui.library.LibraryGroup.BY_AUTHOR
import eu.kanade.tachiyomi.ui.library.LibraryGroup.BY_DEFAULT
import eu.kanade.tachiyomi.ui.library.LibraryGroup.BY_LANGUAGE
import eu.kanade.tachiyomi.ui.library.LibraryGroup.BY_SOURCE
import eu.kanade.tachiyomi.ui.library.LibraryGroup.BY_STATUS
import eu.kanade.tachiyomi.ui.library.LibraryGroup.BY_TAG
import eu.kanade.tachiyomi.ui.library.LibraryGroup.BY_TRACK_STATUS
import eu.kanade.tachiyomi.ui.library.LibraryGroup.UNGROUPED
import eu.kanade.tachiyomi.ui.library.display.TabbedLibraryDisplaySheet
import eu.kanade.tachiyomi.ui.library.filter.FilterBottomSheet
import eu.kanade.tachiyomi.ui.main.BottomSheetController
import eu.kanade.tachiyomi.ui.main.FloatingSearchInterface
import eu.kanade.tachiyomi.ui.main.MainActivity
import eu.kanade.tachiyomi.ui.main.RootSearchInterface
import eu.kanade.tachiyomi.ui.base.TabItem
import eu.kanade.tachiyomi.ui.base.TabMode
import eu.kanade.tachiyomi.ui.base.TabsPagerSync
import eu.kanade.tachiyomi.ui.manga.MangaDetailsController
import eu.kanade.tachiyomi.ui.migration.manga.design.PreMigrationController
import eu.kanade.tachiyomi.ui.reader.ReaderActivity
import eu.kanade.tachiyomi.ui.source.BrowseSourceType
import eu.kanade.tachiyomi.ui.source.globalsearch.GlobalSearchController
import epigraph.books.local.LocalBook
import epigraph.books.importing.LocalBookPrivateImporter
import epigraph.books.local.LocalBookImportService
import epigraph.books.local.LocalBookRepository
import epigraph.books.ui.LocalBookReaderActivity
import epigraph.books.ui.LocalBookDetailsController
import epigraph.books.ui.UnifiedLibraryBooksView
import epigraph.library.LibraryShareCard
import epigraph.library.LibraryShareCardWork
import epigraph.library.LibraryShareText
import epigraph.library.LibraryShareWork
import eu.kanade.tachiyomi.util.storage.getUriCompat
import eu.kanade.tachiyomi.util.system.toast
import android.content.ClipData
import epigraph.sync.core.assets.BookAssetCoordinator
import epigraph.ui.motion.CoverReturnChangeHandler
import epigraph.ui.motion.ListEntryAnimation
import eu.kanade.tachiyomi.util.isLocal
import eu.kanade.tachiyomi.util.moveCategories
import eu.kanade.tachiyomi.util.system.contextCompatDrawable
import eu.kanade.tachiyomi.util.system.disableItems
import eu.kanade.tachiyomi.util.system.dpToPx
import eu.kanade.tachiyomi.util.system.getResourceColor
import eu.kanade.tachiyomi.util.system.getResourceDrawable
import eu.kanade.tachiyomi.util.system.ignoredSystemInsets
import eu.kanade.tachiyomi.util.system.isImeVisible
import eu.kanade.tachiyomi.util.system.launchIO
import eu.kanade.tachiyomi.util.system.launchUI
import eu.kanade.tachiyomi.util.system.materialAlertDialog
import eu.kanade.tachiyomi.util.system.rootWindowInsetsCompat
import eu.kanade.tachiyomi.util.view.activityBinding
import eu.kanade.tachiyomi.util.view.appBar
import eu.kanade.tachiyomi.util.view.collapse
import eu.kanade.tachiyomi.util.view.compatToolTipText
import eu.kanade.tachiyomi.util.view.dismissSafely
import eu.kanade.tachiyomi.util.view.expand
import eu.kanade.tachiyomi.util.view.fullAppBarHeight
import eu.kanade.tachiyomi.util.view.getItemView
import eu.kanade.tachiyomi.util.view.hide
import eu.kanade.tachiyomi.util.view.isControllerVisible
import eu.kanade.tachiyomi.util.view.isExpanded
import eu.kanade.tachiyomi.util.view.installLocalMenu
import eu.kanade.tachiyomi.util.view.isHidden
import eu.kanade.tachiyomi.util.view.isSettling
import eu.kanade.tachiyomi.util.view.scrollViewWith
import eu.kanade.tachiyomi.util.view.searchToolbar
import eu.kanade.tachiyomi.util.view.setAppBarBG
import eu.kanade.tachiyomi.util.view.setAction
import eu.kanade.tachiyomi.util.view.setMessage
import eu.kanade.tachiyomi.util.view.setOnQueryTextChangeListener
import eu.kanade.tachiyomi.util.view.setPositiveButton
import eu.kanade.tachiyomi.util.view.setStyle
import eu.kanade.tachiyomi.util.view.setTitle
import eu.kanade.tachiyomi.util.view.smoothScrollToTop
import eu.kanade.tachiyomi.util.view.snack
import eu.kanade.tachiyomi.util.view.text
import eu.kanade.tachiyomi.util.view.fadeTransactionHandler
import eu.kanade.tachiyomi.util.view.withFadeTransaction
import eu.kanade.tachiyomi.widget.EmptyView
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlin.random.nextInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import yokai.domain.category.CategoryLibrary
import yokai.domain.library.LibraryPreferences
import yokai.domain.ui.UiPreferences
import yokai.domain.manga.MangaRepository
import yokai.i18n.MR
import co.touchlab.kermit.Logger
import yokai.util.lang.getString
import android.R as AR

open class LibraryController(
    bundle: Bundle? = null,
    val uiPreferences: UiPreferences = get(),
    val preferences: PreferencesHelper = get(),
) : BaseCoroutineController<LibraryControllerBinding, LibraryPresenter>(bundle),
    ActionMode.Callback,
    FlexibleAdapter.OnItemClickListener,
    FlexibleAdapter.OnItemLongClickListener,
    FlexibleAdapter.OnItemMoveListener,
    LibraryCategoryAdapter.LibraryListener,
    BottomSheetController,
    RootSearchInterface,
    FloatingSearchInterface,
    eu.kanade.tachiyomi.ui.base.LocalAppBarOwner,
    eu.kanade.tachiyomi.ui.main.RootTabContent,
    eu.kanade.tachiyomi.ui.main.TabbedInterface {

    override val hostsOwnAppBar: Boolean = true

    override fun localAppBar(): eu.kanade.tachiyomi.ui.base.ExpandedAppBarLayout? =
        if (isBindingInitialized) binding.appBar else null

    override fun localScrollView(): RecyclerView? = when {
        !isBindingInitialized -> null
        binding.libraryPager.isVisible -> pagerAdapter?.recyclerForPosition(binding.libraryPager.currentItem)
        else -> binding.libraryGridRecycler.recycler
    }

    override fun onSetupLocalChrome() {
        val appBar = binding.appBar
        appBar.alpha = 1f
        appBar.isInvisible = false
        appBar.lockYPos = false
        appBar.hideBigView(useSmall = false)
        appBar.setToolbarModeBy(this)
        refreshDisplayChrome()
        appBar.y = 0f
        appBar.updateAppBarAfterY(binding.libraryGridRecycler.recycler)
        setupToolbarMenu()
        seedSearchFromState()
        if (!booksModeReconciledForView) {
            // Android restores the view hierarchy (adapter/icon/subtitle), but not ordinary
            // controller fields. Reapply the persisted dataset mode so restored chrome can never
            // look like Books while the controller is still executing Comics rules.
            setBooksMode(args.getBoolean(ARG_BOOKS_MODE, false), force = true)
            booksModeReconciledForView = true
        }
    }

    // The only display-mode-dependent chunk of chrome. Extracted so reconcileDisplaySurface can
    // refresh just this without going through the full onSetupLocalChrome chain (which
    // used to drag setupToolbarMenu's now-removed seed block along — the recursion source).
    private fun refreshTabStrip() {
        val appBar = binding.appBar
        val visibleCats = if (isTabbedMode) visibleTabCategories() else emptyList()
        val showStrip = isTabbedMode && visibleCats.size > 1 && !presenter.forceShowAllCategories
        if (showStrip) {
            val selectedIdx = visibleCats.indexOfFirst { it.order == activeCategory }
                .takeIf { it >= 0 } ?: 0
            val showCounts = preferences.categoryNumberOfItems().get()
            appBar.applyTabs(
                items = visibleCats.map { cat ->
                    TabItem.Badged(
                        text = cat.name,
                        // Null hides the badge when "show number of items" is off — honoring the pref in tabbed mode.
                        count = if (showCounts) cat.id?.let { presenter.getItemCountInCategories(it) } ?: 0 else null,
                    )
                },
                selectedIndex = selectedIdx,
                mode = TabMode.Scrollable,
                onSelected = { idx ->
                    if (binding.libraryPager.currentItem != idx) {
                        binding.libraryPager.setCurrentItem(idx, true)
                    }
                },
                onReselected = {
                    pagerAdapter?.recyclerForPosition(binding.libraryPager.currentItem)
                        ?.smoothScrollToTop()
                },
                pagerSync = TabsPagerSync(
                    pager = binding.libraryPager,
                    onPageSelected = { position ->
                        onLibraryPageSelected(position, visibleCats)
                    },
                ),
            )
        } else {
            appBar.clearTabs()
        }
    }

    /**
     * Comics / Books pill in the app bar (the desktop's toggle), hosted as the action view of the
     * books menu item. A menu re-inflate drops the view, so it is recreated here each time. The
     * collapsed app bar shows only the item's icon and title, which name the library it switches to.
     */
    private fun updateBooksToggleItem() {
        val item = appBar()?.mainToolbar?.menu?.findItem(R.id.action_books) ?: return
        val context = view?.context ?: return
        item.title = context.getString(
            if (booksMode) MR.strings.library_switch_to_comics else MR.strings.library_switch_to_books,
        )
        item.setIcon(if (booksMode) R.drawable.ic_library_outline_24dp else R.drawable.ic_book_open_outline_24dp)
        item.setSegmentedSwitchActionView(
            context = context,
            options = listOf(
                false to context.getString(MR.strings.library_comics),
                true to context.getString(R.string.epigraph_books),
            ),
            selected = booksModeState,
            onSelect = { setBooksMode(it) },
        )
    }

    private fun refreshDisplayChrome() {
        refreshTabStrip()
        showMiniBar()
    }

    // Idempotent: inflates the menu, attaches the modifier icon, and installs the query
    // text listener. Does NOT seed the SearchView's text from this.query — that one-shot
    // restore lives in seedSearchFromState(), called from onSetupLocalChrome.
    private fun setupToolbarMenu() {
        installLocalMenu(R.menu.library)
        updateBooksToggleItem()
        if (booksMode) {
            appBar()?.mainToolbar?.menu?.findItem(R.id.action_filter)?.isVisible = true
        }
        // Search is provided by the shared search card. Keeping the toolbar search action hidden
        // preserves the Comics chrome and leaves the filter action in the same slot for Books.
        appBar()?.mainToolbar?.menu?.findItem(R.id.action_search)?.isVisible = false

        val pill = searchToolbar() ?: return
        val searchView = pill.searchView
        pill.setQueryHint(view?.context?.getString(MR.strings.library_search_hint), query.isEmpty())

        showAllCategoriesView = showAllCategoriesView ?: (searchView as? MiniSearchView)?.addSearchModifierIcon { context ->
            ImageView(context).apply {
                isSelected = presenter.forceShowAllCategories
                isGone = true
                setOnClickListener {
                    presenter.forceShowAllCategories = !presenter.forceShowAllCategories
                    presenter.updateLibrary()
                    isSelected = presenter.forceShowAllCategories
                }
                val pad = 12.dpToPx
                setPadding(pad, 0, pad, 0)
                setImageResource(R.drawable.ic_show_all_categories_24dp)
                background = context.getResourceDrawable(android.R.attr.selectableItemBackgroundBorderless)
                imageTintList = ColorStateList.valueOf(context.getResourceColor(R.attr.actionBarTintColor))
                compatToolTipText = view?.context?.getString(MR.strings.show_all_categories)
            }
        }

        setOnQueryTextChangeListener(searchView) {
            if (!it.isNullOrEmpty() && binding.recyclerCover.isClickable) {
                showCategories(false)
            }
            search(it)
        }
    }

    // Restore SearchView state from this.query. No-ops when already in sync. Safe to call
    // from any chrome path because the in-sync guard prevents the setQuery → listener →
    // search recursion that flatten-on-search used to trigger.
    private fun seedSearchFromState() {
        val pill = searchToolbar() ?: return
        val searchView = pill.searchView ?: return
        if (searchView.query?.toString().orEmpty() == query) return
        if (query.isNotEmpty()) {
            if (pill.isSearchExpanded != true) pill.searchItem?.expandActionView()
            searchView.setQuery(query, false)
            searchView.clearFocus()
        } else if (pill.isSearchExpanded == true) {
            pill.searchItem?.collapseActionView()
        }
    }

    /**
     * Drain a query handed off via [MainActivity.pendingLibrarySearch] (e.g. manga-details
     * "Search library") into the live search bar. Read-and-clear so it applies exactly once
     * even though several activation hooks (onTabActivated, onChangeEnded, onActivityResumed)
     * may all fire it during a single hand-off. Expands the pill and routes through [search]
     * so the query reaches the visible adapters (continuous mAdapter or per-tab pages).
     */
    fun consumePendingLibrarySearch() {
        if (!isBindingInitialized) return
        val main = activity as? MainActivity ?: return
        val pending = main.pendingLibrarySearch ?: return
        main.pendingLibrarySearch = null
        val pill = searchToolbar() ?: return
        if (pill.isSearchExpanded != true) pill.searchItem?.expandActionView()
        val searchView = pill.searchView
        if (searchView != null) {
            // setQuery drives onQueryTextChange → search(); clearFocus avoids popping the keyboard.
            searchView.setQuery(pending, false)
            searchView.clearFocus()
        } else {
            search(pending)
        }
    }

    /**
     * Library only owns the activity tab bar when the user picked tabbed display mode
     * AND the strip is actually rendered right now. fullAppBarHeight (via this flag)
     * decides whether to reserve 48dp for the strip in the recycler's top padding;
     * keeping it `true` while flatten-on-search has hidden the strip would leave a
     * dead 48dp gap above the results. Mirrors the `showStrip` condition in
     * [reconcileDisplaySurface] / [onSetupLocalChrome] so layout math and chrome agree.
     */
    override val showActivityTabs: Boolean
        get() = isTabbedMode &&
            !presenter.forceShowAllCategories &&
            visibleTabCategories().size > 1

    init {
        retainViewMode = RetainViewMode.RETAIN_DETACH
    }

    /**
     * Position of the active category.
     */
    private var activeCategory: Int = preferences.lastUsedCategory().get()
    private var lastUsedCategory: Int = preferences.lastUsedCategory().get()

    private var justStarted = true

    /**
     * Action mode for selections.
     */
    private var actionMode: ActionMode? = null

    private var libraryLayout: Int = preferences.libraryLayout().get()

    val libraryLayoutValue: Int get() = libraryLayout

    private var pagerAdapter: LibraryPagerAdapter? = null

    private val isTabbedMode: Boolean
        // FilteredLibraryController (sub-class) has no tab strip and renders a flat filtered list;
        // it must always use the continuous mAdapter surface that receives the title-search filter.
        get() = !booksMode && !isSubClass &&
            preferences.libraryDisplayMode().get() == LibraryItem.DISPLAY_MODE_TABBED

    private val isInSingleCategoryMode: Boolean
        get() = isTabbedMode || !preferences.showAllCategories().get()

    var singleCategory: Boolean = false
        private set
    var hopperAnimation: ValueAnimator? = null
    var catGestureDetector: GestureDetector? = null

    /**
     * Library search query.
     */
    private var query = ""

    /** The query last applied to the Comics adapters; Books searches leave them untouched. */
    private var comicsQuery = ""

    /** Read-only accessor for the per-tab page adapters to seed their filter on bind. */
    val currentQuery: String get() = query

    val isSubClass: Boolean
        get() = this is FilteredLibraryController

    /**
     * Currently selected mangas and local books.
     */
    private val selectedMangas = mutableSetOf<Manga>()
    private val selectedBooks = mutableSetOf<LocalBook>()

    private val hasSelection: Boolean
        get() = selectedMangas.isNotEmpty() || selectedBooks.isNotEmpty()

    private val totalSelectionCount: Int
        get() = selectedMangas.size + selectedBooks.size

    private var mAdapter: LibraryCategoryAdapter? = null
    private var libraryRecyclerPool: RecyclerView.RecycledViewPool? = null
    private val adapter: LibraryCategoryAdapter
        get() = mAdapter!!

    /**
     * Active adapter that owns the visible click/selection surface.
     *
     * Books/novels are a different domain, but their surface is still a
     * LibraryCategoryAdapter. Routing it here keeps click/long-press ownership identical to
     * Comics without making local books pretend to be manga rows in the database.
     */
    private val currentLibraryAdapter: LibraryCategoryAdapter?
        get() = if (booksMode) {
            unifiedBooksView?.libraryAdapter
        } else if (isTabbedMode) {
            pagerAdapter?.adapterForPosition(binding.libraryPager.currentItem) ?: mAdapter
        } else {
            mAdapter
        }

    /** Recycler that visually backs [currentLibraryAdapter]. */
    private val currentLibraryRecycler: RecyclerView
        get() = if (isTabbedMode && !booksMode) {
            pagerAdapter?.recyclerForPosition(binding.libraryPager.currentItem)
                ?: binding.libraryGridRecycler.recycler
        } else {
            binding.libraryGridRecycler.recycler
        }

    /** Iterate every live LibraryCategoryAdapter (mAdapter + each page) so selection edits stay in sync across modes. */
    private fun forEachLibraryAdapter(block: (LibraryCategoryAdapter, RecyclerView) -> Unit) {
        mAdapter?.let { block(it, binding.libraryGridRecycler.recycler) }
        pagerAdapter?.forEachPage(block)
        if (booksMode) unifiedBooksView?.libraryAdapter?.let { block(it, binding.libraryGridRecycler.recycler) }
    }

    /** Apply the controller-wide selection set/mode onto a freshly bound page adapter. Called from LibraryPagerAdapter.bindCategoryItems. */
    /** The staggered cover entry plays on the first non-empty load only, never on refresh or rotation. */
    private var libraryEntryPlayed = false

    /**
     * Plays the first-load entry (DESIGN.md §9 "Entrada de lista") on [recycler]; in tabbed mode only
     * the visible tab's page ([pagePosition]) animates.
     */
    fun playLibraryEntryOnce(recycler: RecyclerView, pagePosition: Int? = null) {
        if (libraryEntryPlayed || !isBindingInitialized) return
        if (pagePosition != null && binding.libraryPager.currentItem != pagePosition) return
        libraryEntryPlayed = true
        ListEntryAnimation.runOnce(recycler)
    }

    fun applySelectionStateTo(adapter: LibraryCategoryAdapter) {
        val targetMode = if (hasSelection) {
            SelectableAdapter.Mode.MULTI
        } else {
            SelectableAdapter.Mode.SINGLE
        }
        if (adapter.mode != targetMode) adapter.mode = targetMode
        if (!hasSelection) return
        selectedMangas.forEach { manga ->
            adapter.allIndexOf(manga).forEach { adapter.addSelection(it) }
        }
        selectedBooks.forEach { book ->
            adapter.allIndexOf(book).forEach { adapter.addSelection(it) }
        }
    }

    private var lastClickPosition = -1

    private var lastItemPosition: Int? = null
    private var lastItem: IFlexible<*>? = null

    override var presenter = LibraryPresenter()

    private var observeLater: Boolean = false
    var searchItem = SearchGlobalItem()
    private val booksSearchItem = SearchGlobalItem()

    var snack: Snackbar? = null
    var displaySheet: TabbedLibraryDisplaySheet? = null

    private var scrollDistance = 0f
    private val scrollDistanceTilHidden = 1000.dpToPx
    private var textAnim: ViewPropertyAnimator? = null
    private var hasExpanded = false

    val hasActiveFilters: Boolean
        get() = if (booksMode) {
            unifiedBooksView?.hasActiveFilters == true
        } else {
            presenter.hasActiveFilters
        }

    var hopperGravity: Int = preferences.hopperGravity().get()
        @SuppressLint("RtlHardcoded")
        set(value) {
            field = value
            binding.jumperCategoryText.updateLayoutParams<CoordinatorLayout.LayoutParams> {
                anchorGravity = when (value) {
                    0 -> Gravity.RIGHT or Gravity.CENTER_VERTICAL
                    2 -> Gravity.LEFT or Gravity.CENTER_VERTICAL
                    else -> Gravity.TOP or Gravity.CENTER_HORIZONTAL
                }
                gravity = anchorGravity
            }
        }

    private var filterTooltip: ViewTooltip? = null
    private var isAnimatingHopper: Boolean? = null
    private var animatorSet: AnimatorSet? = null
    var hasMovedHopper = preferences.shownHopperSwipeTutorial().get()
    private var shouldScrollToTop = false
    private val showCategoryInTitle
        get() = preferences.showCategoryInTitle().get() && presenter.showAllCategories
    private lateinit var elevateAppBar: ((Boolean) -> Unit)

    // Dead-zone (px) absorbed before a tabbed page's large toolbar starts collapsing, so a tiny
    // scroll doesn't slide/recolor it. Matches scrollViewWith's threshold for the continuous mode.
    private val collapseDeadZone = 12.dpToPx
    private var pageScrollAccum = 0

    /** Render surface for the library body: the per-category pager vs. the single continuous recycler. */
    private enum class DisplaySurface { TABBED, CONTINUOUS }

    /**
     * The surface currently shown, as last applied by [reconcileDisplaySurface]. Null until the
     * first reconcile. This is the single source of truth that prevents interleaved callers
     * (resume + library-update + tab-activate within one frame) from flipping the view tree more
     * than once: a reconcile only touches the recyclers when the target surface differs from this.
     */
    private var currentDisplaySurface: DisplaySurface? = null

    /**
     * The surface that SHOULD be shown right now, derived purely from the display-mode preference
     * plus the category set and flatten-on-search flag — i.e. the same `showStrip` predicate
     * [reconcileDisplaySurface] uses, hoisted so the data path ([onNextLibraryUpdate]) can gate on
     * the PREFERENCE-derived target instead of a transient live view-visibility flag. TABBED only
     * when the pref is tabbed, there's >1 visible category, and we're not flattened-on-search; every
     * other case (single category, sub-class picker, flatten) is CONTINUOUS.
     */
    private val targetDisplaySurface: DisplaySurface
        get() = if (
            isTabbedMode &&
            visibleTabCategories().size > 1 &&
            !presenter.forceShowAllCategories
        ) {
            DisplaySurface.TABBED
        } else {
            DisplaySurface.CONTINUOUS
        }

    private var hopperOffset = 0f
    private val maxHopperOffset: Float
        get() = if (activityBinding?.bottomNav != null && !isSubClass) {
            55f.dpToPx
        } else {
            (
                view?.rootWindowInsetsCompat?.getInsets(systemBars())?.bottom?.toFloat()
                    ?: 0f
                ) + 55f.dpToPx
        }

    override val mainRecycler: RecyclerView
        get() = binding.libraryGridRecycler.recycler
    private var staggeredBundle: Parcelable? = null

    // Books and Comics share one RecyclerView; swapping adapters drops the Comics scroll position.
    private var comicsScrollState: Parcelable? = null
    private var staggeredObserver: ViewTreeObserver.OnGlobalLayoutListener? = null
    var isPoppingIn = false
    var tempItems: List<LibraryItem>? = null
    private var rootUiActive = false
    private var pendingInactiveLibraryUpdate: PendingLibraryUpdate? = null

    // Dynamically injected into the search bar, controls category visibility during search
    private var showAllCategoriesView: ImageView? = null

    /** Books/novels are rendered as a second surface of this controller, not a pushed screen. */
    private var unifiedBooksView: UnifiedLibraryBooksView? = null
    private var booksAdapterObserver: RecyclerView.AdapterDataObserver? = null
    private var booksMode = false
        set(value) {
            field = value
            booksModeState.value = value
        }

    /** Drives the Comics / Books pill in the app bar. */
    private val booksModeState = androidx.compose.runtime.mutableStateOf(false)
    private var booksModeReconciledForView = false
    /** Books-only filter state; never persisted through the Comics preference set. */
    private var booksTypeFilter: String? = get<LibraryPreferences>().booksTypeFilter().get().ifEmpty { null }
    private var booksRelinkId: String? = null
    private val localBookRepository: LocalBookRepository = get()
    private val localBookImportService: LocalBookImportService = get()
    private val bookAssetCoordinator: BookAssetCoordinator = get()
    private val mangaRepository: MangaRepository = get()
    private val booksImportRequest = 0xAEB2
    private val booksRelinkRequest = 0xAEB3

    override fun getTitle(): String? {
        setSubtitle()
        return view?.context?.getString(
            if (booksMode) MR.strings.library_books_and_novels else MR.strings.library_comics,
        )
    }

    override fun getSearchTitle(): String? {
        setSubtitle()
        return searchTitle(
            if (preferences.showLibrarySearchSuggestions().get() &&
                preferences.librarySearchSuggestion().get().isNotBlank()
            ) {
                "\"${preferences.librarySearchSuggestion().get()}\""
            } else {
                view?.context?.getString(MR.strings.your_library)?.lowercase(Locale.ROOT)
            },
        )
    }

    val cb = object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_STOP) {
        override fun onStart(
            animation: WindowInsetsAnimationCompat,
            bounds: WindowInsetsAnimationCompat.BoundsCompat,
        ): WindowInsetsAnimationCompat.BoundsCompat {
            hopperOffset = 0f
            updateHopperY()
            return bounds
        }

        override fun onProgress(
            insets: WindowInsetsCompat,
            runningAnimations: List<WindowInsetsAnimationCompat>,
        ): WindowInsetsCompat {
            updateHopperY(insets)
            return insets
        }

        override fun onEnd(animation: WindowInsetsAnimationCompat) {
            updateHopperY()
        }
    }

    private var scrollListener = object : RecyclerView.OnScrollListener() {
        override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
            super.onScrolled(recyclerView, dx, dy)
            val recyclerCover = binding.recyclerCover
            if (!recyclerCover.isClickable && isAnimatingHopper != true) {
                if (preferences.autohideHopper().get()) {
                    hopperOffset += dy
                    hopperOffset = hopperOffset.coerceIn(0f, maxHopperOffset)
                }
                if (!preferences.hideBottomNavOnScroll().get() || activityBinding?.bottomNav == null ||
                    isSubClass
                ) {
                    updateFilterSheetY()
                }
                if (!binding.fastScroller.isFastScrolling) {
                    updateSmallerViewsTopMargins()
                }
                updateHopperAlpha()
            }
            if (!binding.filterBottomSheet.filterBottomSheet.sheetBehavior.isHidden()) {
                scrollDistance += abs(dy)
                if (scrollDistance > scrollDistanceTilHidden) {
                    binding.filterBottomSheet.filterBottomSheet.sheetBehavior?.hide()
                    scrollDistance = 0f
                }
            } else {
                scrollDistance = 0f
            }
            val currentCategory = getHeader()?.category ?: return
            if (currentCategory.order != activeCategory) {
                saveActiveCategory(currentCategory)
                if (!isTabbedMode && !showCategoryInTitle && presenter.categories.size > 1 && dy != 0 && recyclerView.translationY == 0f) {
                    showCategoryText(currentCategory.name)
                }
            }
            // Books groups are not Comics categories, so they never become its last used one.
            if (booksMode) return
            val savedCurrentCategory = getHeader(true)?.category ?: return
            if (savedCurrentCategory.order != lastUsedCategory) {
                lastUsedCategory = savedCurrentCategory.order
                if (!isSubClass) {
                    preferences.lastUsedCategory().set(savedCurrentCategory.order)
                }
            }
        }

        override fun onScrollStateChanged(recyclerView: RecyclerView, newState: Int) {
            super.onScrollStateChanged(recyclerView, newState)
            when (newState) {
                RecyclerView.SCROLL_STATE_DRAGGING -> {
                    binding.fastScroller.showScrollbar()
                }
                RecyclerView.SCROLL_STATE_IDLE -> {
                    updateHopperPosition()
                }
            }
            if (newState != RecyclerView.SCROLL_STATE_IDLE) {
                removeStaggeredObserver()
            }
        }
    }

    fun updateHopperAlpha() {
        binding.roundedCategoryHopper.upCategory.alpha = if (isAtTop()) 0.25f else 1f
        binding.roundedCategoryHopper.downCategory.alpha = if (isAtBottom()) 0.25f else 1f
    }

    private fun removeStaggeredObserver() {
        if (staggeredObserver != null) {
            binding.libraryGridRecycler.recycler.viewTreeObserver.removeOnGlobalLayoutListener(
                staggeredObserver,
            )
            staggeredObserver = null
        }
    }

    fun updateFilterSheetY() {
        val bottomBar = if (!isSubClass) activityBinding?.bottomNav else null
        val systemInsets = view?.rootWindowInsetsCompat?.getInsets(systemBars())
        val bottomSheet = binding.filterBottomSheet.filterBottomSheet
        if (bottomBar != null) {
            bottomSheet.translationY = if (bottomSheet.sheetBehavior.isHidden()) {
                bottomBar.translationY - bottomBar.height
            } else {
                0f
            }
            val pad = bottomBar.translationY - bottomBar.height
            val padding = max((-pad).toInt(), systemInsets?.bottom ?: 0)
            bottomSheet.updatePaddingRelative(bottom = padding)

            bottomSheet.sheetBehavior?.peekHeight = 60.dpToPx + padding
            updateHopperY()
            binding.fastScroller.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                bottomMargin = -pad.toInt()
            }
        } else {
            bottomSheet.updatePaddingRelative(bottom = systemInsets?.bottom ?: 0)
            updateHopperY()
            bottomSheet.sheetBehavior?.peekHeight = 60.dpToPx + (systemInsets?.bottom ?: 0)
        }
    }

    fun updateHopperPosition() {
        val shortAnimationDuration = resources?.getInteger(
            AR.integer.config_shortAnimTime,
        ) ?: 0
        if (preferences.autohideHopper().get()) {
            val bottomBar = if (isSubClass) null else activityBinding?.bottomNav
            // Flow same snap rules as bottom nav
            val closerToHopperBottom = hopperOffset > maxHopperOffset / 2
            val halfWayBottom = bottomBar?.height?.toFloat()?.div(2) ?: 0f
            val closerToBottom = (bottomBar?.translationY ?: 0f) > halfWayBottom
            val atTop = !binding.libraryGridRecycler.recycler.canScrollVertically(-1)
            val closerToEdge =
                if (preferences.hideBottomNavOnScroll().get() && bottomBar != null) {
                    closerToBottom && !atTop
                } else {
                    closerToHopperBottom
                }
            val end = if (closerToEdge) maxHopperOffset else 0f
            hopperAnimation?.cancel()
            val alphaAnimation = ValueAnimator.ofFloat(hopperOffset, end)
            alphaAnimation.addUpdateListener { valueAnimator ->
                hopperOffset = valueAnimator.animatedValue as Float
                updateHopperY()
            }
            alphaAnimation.doOnEnd {
                hopperOffset = end
                updateHopperY()
            }
            alphaAnimation.duration = shortAnimationDuration.toLong()
            hopperAnimation = alphaAnimation
            alphaAnimation.start()
        }
    }

    fun saveActiveCategory(category: Category) {
        activeCategory = category.order
        val headerItem = getHeader() ?: return
        binding.headerTitle.text = headerItem.category.name
        setActiveCategory()
    }

    private fun setActiveCategory() {
        if (booksMode) {
            binding.headerTitle.text = booksHeaderName()
            setSubtitle()
            return
        }
        val currentCategory = presenter.categories.indexOfFirst {
            if (presenter.showAllCategories) it.order == activeCategory else presenter.currentCategoryId == it.id
        }
        if (currentCategory > -1) {
            binding.categoryRecycler.setCategories(currentCategory)
            binding.headerTitle.text = presenter.categories[currentCategory].name
            setSubtitle()
        }
    }

    /**
     * Library has two display modes: continuous (single scrolling RecyclerView for all
     * categories) and tabbed (a ViewPager with one RecyclerView per category and the
     * activity tab strip as the pill bar). The visible surface is a pure function of the
     * display-mode PREFERENCE plus the category set / flatten-on-search flag — never of the
     * live view-visibility flags, which transiently disagree while several callers
     * (onActivityResumed, onNextLibraryUpdate, onTabActivated, POP_ENTER, search) fire in the
     * same frame.
     *
     * Idempotent and the SINGLE entry point for surface changes: it tracks the shown surface in
     * [currentDisplaySurface] and only flips the view tree when the computed target differs.
     * Chrome that can change without a surface change (tab strip labels/counts, mini bar) is
     * refreshed every call. Full chrome wire-up still lives in [onSetupLocalChrome].
     *
     * WHY this kills the flash: the continuous recycler is only ever made visible by
     * [applyContinuousViewTree], and that runs only when the target is CONTINUOUS. An update
     * arriving mid-transition while the pref is tabbed computes target TABBED, sees the surface
     * is already TABBED, and is a no-op for the recyclers — so no caller can show-then-hide the
     * continuous recycler within a frame.
     */
    private fun reconcileDisplaySurface(
        forceRebuild: Boolean = false,
        refreshChrome: Boolean = true,
    ) {
        if (!isControllerVisible) return
        val target = targetDisplaySurface
        // forceRebuild reapplies the tree even when the surface is unchanged — used by the
        // onNextLibraryUpdate path when the category SET changed (reorder/add/remove) so the
        // pager rebinds its pages, since the surface tracker alone wouldn't detect that.
        if (target != currentDisplaySurface || forceRebuild) {
            when (target) {
                DisplaySurface.TABBED -> applyTabbedViewTree()
                DisplaySurface.CONTINUOUS -> applyContinuousViewTree()
            }
            currentDisplaySurface = target
        }
        if (refreshChrome) refreshDisplayChrome()
    }

    /**
     * Bring the per-category pager into view, push the continuous recycler off-screen,
     * and reset the appbar to the active page's scroll offset. Tab-strip state is
     * applied separately through [refreshTabStrip] — this method only manipulates
     * Library's own view subtree and the appbar Y position.
     */
    private fun applyTabbedViewTree() {
        // Contract: never show the pager unless the pref is tabbed. Guards against a stray direct
        // call ever revealing the pager in continuous mode.
        if (!isTabbedMode) return
        val visibleCats = visibleTabCategories()
        binding.libraryGridRecycler.recycler.isVisible = false
        binding.libraryPager.isVisible = true
        // Empty the continuous-mode adapter immediately. Even though its recycler is GONE,
        // the next library update would otherwise re-populate it before the guard in
        // onNextLibraryUpdate takes effect — leaving stale categories+headers ready to
        // render if the view is briefly measured during a transition.
        mAdapter?.setItems(emptyList())

        val adapter = pagerAdapter ?: LibraryPagerAdapter(this).also { pagerAdapter = it }
        val categoriesChanged = adapter.categories.map { it.id } != visibleCats.map { it.id }
        adapter.categories = visibleCats
        if (binding.libraryPager.adapter !== adapter) {
            binding.libraryPager.adapter = adapter
        } else if (!categoriesChanged) {
            // A changed category set dispatches notifyDataSetChanged with POSITION_NONE;
            // rebinding those old pages here would fully submit rows that ViewPager is about
            // to destroy and recreate anyway.
            adapter.refreshAll()
        }

        val selectedIdx = visibleCats.indexOfFirst { it.order == activeCategory }
            .takeIf { it >= 0 } ?: 0
        if (binding.libraryPager.currentItem != selectedIdx) {
            binding.libraryPager.setCurrentItem(selectedIdx, false)
        }

        // Category overlay margin tracks the tab strip height — recompute now that the
        // strip is about to appear, since inset events don't fire just for our addition.
        view?.post {
            val systemTop = appBar()?.rootWindowInsetsCompat
                ?.getInsets(systemBars())?.top ?: 0
            binding.categoryRecycler.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                topMargin = systemTop +
                    (searchToolbar()?.height ?: 0) +
                    48.dpToPx + // tab strip height
                    12.dpToPx
            }
        }

        val pageRecycler = pagerAdapter?.recyclerForPosition(binding.libraryPager.currentItem)
        appBar()?.let { appBar ->
            appBar.lockYPos = false
            appBar.updateAppBarAfterY(pageRecycler)
        }
        pageRecycler?.let(::syncPageToolbarBackground)
    }

    /**
     * Detach the pager and bring the continuous recycler back into view. Called when
     * Library leaves tabbed mode, or when the tabbed-eligible category set drops to ≤1
     * (single category, or flatten-on-search). Tab-strip state is cleared separately
     * through [refreshTabStrip].
     */
    private fun applyContinuousViewTree() {
        // Contract: never reveal the continuous recycler while a multi-category tabbed surface is
        // the real target (pref tabbed, >1 category, not flatten-on-search). Continuous is still
        // the correct surface in tabbed mode for single-category and flatten-on-search, so the
        // guard mirrors the showStrip target rather than the bare pref.
        if (isTabbedMode && visibleTabCategories().size > 1 && !presenter.forceShowAllCategories) return
        binding.libraryPager.adapter = null
        binding.libraryPager.isVisible = false
        binding.libraryGridRecycler.recycler.isVisible = true
        // Repopulate mAdapter — it was emptied while tabbed view was active. Without
        // this, code paths that toggle without firing a fresh onNextLibraryUpdate
        // (e.g. flatten on search-across-tabs) would leave the recycler empty.
        if (mAdapter?.itemCount == 0) {
            mAdapter?.setItems(presenter.libraryItemsToDisplay)
        }
        view?.post {
            val systemTop = appBar()?.rootWindowInsetsCompat
                ?.getInsets(systemBars())?.top ?: 0
            binding.categoryRecycler.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                topMargin = systemTop +
                    (searchToolbar()?.height ?: 0) +
                    12.dpToPx
            }
        }
        appBar()?.lockYPos = false
        if (::elevateAppBar.isInitialized) {
            elevateAppBar(binding.libraryGridRecycler.recycler.canScrollVertically(-1))
        }
    }

    fun pageRecyclerTopPadding(): Int {
        val systemTop = appBar()?.rootWindowInsetsCompat
            ?.getInsets(WindowInsetsCompat.Type.systemBars())?.top ?: 0
        // fullAppBarHeight already accounts for the tab strip when [showActivityTabs] is true.
        val appBarHeight = fullAppBarHeight ?: (appBar()?.attrToolbarHeight ?: 0)
        return systemTop + appBarHeight
    }

    /**
     * Same shape as [scrollViewWith]'s `atTopOfRecyclerView`: under a large toolbar with the activity
     * tab strip, "at top" means we haven't scrolled past the cardFrame area, not just dy>0.
     */
    private fun atTopOfPageRecycler(recycler: RecyclerView): Boolean {
        val ab = activityBinding ?: return true
        if (appBar()!!.useLargeToolbar == false) return !recycler.canScrollVertically(-1)
        return recycler.computeVerticalScrollOffset() - recycler.paddingTop <=
            0 - appBar()!!.paddingTop - ab.toolbar.height - 48.dpToPx
    }

    private fun syncPageToolbarBackground(recycler: RecyclerView) {
        val appBar = appBar() ?: return
        setAppBarBG(appBar.backgroundProgressForScroll(!atTopOfPageRecycler(recycler)), includeTabView = true)
    }

    private fun syncLibraryToolbarBackground(scrolled: Boolean) {
        val appBar = appBar() ?: return
        val pageRecycler = pagerAdapter?.recyclerForPosition(binding.libraryPager.currentItem)
        if (showActivityTabs && pageRecycler != null) {
            syncPageToolbarBackground(pageRecycler)
        } else {
            val progress = appBar.backgroundProgressForScroll(scrolled)
            setAppBarBG(progress, includeTabView = showActivityTabs)
        }
    }

    /**
     * Mirrors [scrollViewWith]'s onScrolled for the per-tab recycler. The appbar position is still
     * driven by the page delta, while the background is derived from that position so color and
     * collapse stay in phase.
     */
    fun onPageRecyclerScrolled(recycler: RecyclerView, dy: Int) {
        if (!isControllerVisible) return
        val appBar = appBar() ?: return
        if (appBar.height <= 0) return
        if (!recycler.canScrollVertically(-1)) {
            appBar.y = 0f
            appBar.updateAppBarAfterY(recycler)
            pageScrollAccum = 0
            syncPageToolbarBackground(recycler)
        } else {
            // Dead-zone before the large toolbar begins collapsing — mirrors scrollViewWith so a
            // 1px scroll on a tabbed page doesn't slide/recolor the header. See collapseDeadZone.
            if (appBar.useLargeToolbar && appBar.y >= 0f && dy > 0 && pageScrollAccum < collapseDeadZone) {
                pageScrollAccum += dy
                if (pageScrollAccum < collapseDeadZone) {
                    appBar.y = 0f
                    appBar.updateAppBarAfterY(recycler)
                    syncPageToolbarBackground(recycler)
                    return
                }
            }
            if (appBar.y >= 0f && dy < 0) pageScrollAccum = 0
            appBar.y -= dy
            // Pin the small toolbar + search card + tabs strip when scrolled. updateAppBarAfterY's
            // own clamp on phones is [-realHeight, smallHeight] — wide enough that a fast dy or a
            // residual offset (e.g. swiping back to a previously-scrolled tab) pushes appBar.y
            // well below smallHeight, sending the tabs and search card off-screen. The bg color
            // paints onto the now-hidden appbar, so visually it looks like the header vanished
            // into an empty band at the top. Holding appBar.y at smallHeight keeps the scrolled
            // variant pinned (which is what the tabbed-mode design assumes).
            val pinnedY = -appBar.height.toFloat() +
                appBar.attrToolbarHeight + appBar.paddingTop + 48.dpToPx
            if (appBar.y < pinnedY) appBar.y = pinnedY
            appBar.updateAppBarAfterY(recycler)
            syncPageToolbarBackground(recycler)
        }
    }

    fun onPageRecyclerScrollIdle(recycler: RecyclerView) {
        if (!isControllerVisible) return
        val appBar = appBar() ?: return
        if (appBar.height <= 0) return
        appBar.snapAppBarY(this, recycler) {
            syncPageToolbarBackground(recycler)
        }
        syncPageToolbarBackground(recycler)
    }

    /**
     * Categories shown as tabs. The presenter already excludes the collapsed-from-continuous flag
     * for tabbed mode (see LibraryPresenter.getLibraryItems / getDynamicLibraryItems), so the
     * remaining `isHidden` filter is just a defensive guard against transient stale state.
     */
    private fun visibleTabCategories(): List<Category> =
        presenter.categories.filter { !it.isHidden }

    /**
     * Flatten-on-search transition. With `forceShowAllCategories` ON a non-blank query merges
     * every category into one flat continuous list (tab strip hidden); with it OFF the surface
     * stays TABBED and each tab filters in place. Routed through the same reconcile so the
     * flatten↔unflatten flip can't race the other surface callers.
     */
    private fun applyTabbedSearchVisibility() {
        if (!isTabbedMode) return
        reconcileDisplaySurface()
        // Flatten OFF: the per-tab pages own the visible data, so the continuous mAdapter must
        // stay empty — otherwise its (hidden) recycler holds the full category list + section
        // headers ready to leak under the tab strip if it's ever briefly measured. reconcile
        // already emptied it on the TABBED transition, but reassert here since search can run
        // without a fresh surface flip (flag unchanged → no reconcile rebuild).
        if (targetDisplaySurface == DisplaySurface.TABBED) {
            if (mAdapter?.itemCount != 0) mAdapter?.setItems(emptyList())
        }
    }

    fun showMiniBar() {
        if (booksMode) {
            binding.headerCard.isVisible = showCategoryInTitle
            binding.headerTitle.text = booksHeaderName()
            setSubtitle()
            return
        }
        binding.headerCard.isVisible = showCategoryInTitle
        setSubtitle()
    }

    private fun setSubtitle() {
        // Books groups play the part of Comics categories; a single group is not named, as with
        // a single-category Comics library.
        val multipleCategories = if (booksMode) {
            (currentLibraryAdapter?.getHeaderPositions()?.size ?: 0) > 1
        } else {
            !singleCategory && presenter.showAllCategories
        }
        if (isBindingInitialized && multipleCategories && presenter.showAllCategories &&
            !binding.headerTitle.text.isNullOrBlank() && !binding.recyclerCover.isClickable &&
            isControllerVisible
        ) {
            searchToolbar()?.subtitle = binding.headerTitle.text.toString()
        } else {
            searchToolbar()?.subtitle = null
        }
    }

    fun showCategoryText(name: String) {
        textAnim?.cancel()
        binding.jumperCategoryText.alpha = 1f
        binding.jumperCategoryText.text = name
        textAnim = binding.jumperCategoryText.animate().alpha(0f).setDuration(250L).setStartDelay(
            2000,
        )
        textAnim?.start()
    }

    fun isAtTop(): Boolean {
        if (booksMode) return !binding.libraryGridRecycler.recycler.canScrollVertically(-1)
        return if (presenter.showAllCategories) {
            !binding.libraryGridRecycler.recycler.canScrollVertically(-1)
        } else {
            getVisibleHeader()?.category?.order == presenter.categories.minOfOrNull { it.order }
        }
    }

    fun isAtBottom(): Boolean {
        if (booksMode) return !binding.libraryGridRecycler.recycler.canScrollVertically(1)
        return if (presenter.showAllCategories) {
            !binding.libraryGridRecycler.recycler.canScrollVertically(1)
        } else {
            getVisibleHeader()?.category?.order == presenter.categories.maxOfOrNull { it.order }
        }
    }

    private fun showFilterTip() {
        if (preferences.shownFilterTutorial().get() || !hasExpanded) return
        if (filterTooltip != null) return
        val activityBinding = activityBinding ?: return
        val activity = activity ?: return
        val icon = (activityBinding.bottomNav ?: activityBinding.sideNav)?.getItemView(R.id.nav_library) ?: return
        filterTooltip =
            ViewTooltip.on(activity, icon).autoHide(false, 0L).align(ViewTooltip.ALIGN.START)
                .position(ViewTooltip.Position.TOP)
                .text(MR.strings.tap_library_to_show_filters)
                .textColor(activity.getResourceColor(R.attr.colorOnSecondary))
                .color(activity.getResourceColor(materialR.attr.colorSecondary))
                .textSize(TypedValue.COMPLEX_UNIT_SP, 15f).withShadow(false)
                .corner(30).arrowWidth(15).arrowHeight(15).distanceWithView(0)

        filterTooltip?.show()
    }

    private fun openRandomManga(global: Boolean) {
        val items =
            if (global) { presenter.currentLibraryItems } else { adapter.currentItems }
                .filterIsInstance<LibraryMangaItem>()
                .filter { !it.manga.manga.initialized || it.manga.unread > 0 }
        if (items.isNotEmpty()) {
            val item = items.random()
            openManga(item.manga.manga)
        }
    }

    internal fun showGroupOptions() {
        val groupItems = mutableListOf(BY_DEFAULT, BY_TAG, BY_SOURCE, BY_STATUS, BY_AUTHOR)
        if (presenter.isLoggedIntoTracking) {
            groupItems.add(BY_TRACK_STATUS)
        }
        groupItems.add(BY_LANGUAGE)
        if (presenter.isCategoryMoreThanOne()) {
            groupItems.add(UNGROUPED)
        }
        val items = groupItems.map { id ->
            MaterialMenuSheet.MenuSheetItem(
                id,
                LibraryGroup.groupTypeDrawableRes(id),
                LibraryGroup.groupTypeStringRes(id, presenter.isCategoryMoreThanOne()),
            )
        }
        MaterialMenuSheet(
            activity!!,
            items,
            activity!!.getString(MR.strings.group_library_by),
            presenter.groupType,
        ) { _, item ->
            if (!isSubClass) {
                preferences.groupLibraryBy().set(item)
            }
            presenter.groupType = item
            shouldScrollToTop = true
            presenter.updateLibrary()
            true
        }.show()
    }

    internal fun showDisplayOptions() {
        if (displaySheet == null) {
            displaySheet = TabbedLibraryDisplaySheet(this)
            displaySheet?.show()
        }
    }

    internal fun closeTip() {
        if (filterTooltip != null) {
            filterTooltip?.close()
            filterTooltip = null
            if (!isSubClass) {
                preferences.shownFilterTutorial().set(true)
            }
        }
    }

    override fun createBinding(inflater: LayoutInflater) = LibraryControllerBinding.inflate(inflater)

    @SuppressLint("ClickableViewAccessibility")
    override fun onViewCreated(view: View) {
        super.onViewCreated(view)
        booksModeReconciledForView = false
        unifiedBooksView = UnifiedLibraryBooksView(
            context = view.context,
            libraryController = this,
            localBookRepository = localBookRepository,
            mangaRepository = mangaRepository,
            sourceManager = presenter.sourceManager,
            preferences = preferences,
            uiPreferences = uiPreferences,
            onStatus = { message -> view.snack(message) },
            onContentChanged = ::scheduleBooksEmptyStateUpdate,
        ).also { booksView ->
            booksAdapterObserver = object : RecyclerView.AdapterDataObserver() {
                override fun onChanged() = scheduleBooksEmptyStateUpdate()
                override fun onItemRangeInserted(positionStart: Int, itemCount: Int) = scheduleBooksEmptyStateUpdate()
                override fun onItemRangeRemoved(positionStart: Int, itemCount: Int) = scheduleBooksEmptyStateUpdate()
                override fun onItemRangeChanged(positionStart: Int, itemCount: Int) = scheduleBooksEmptyStateUpdate()
            }.also(booksView.libraryAdapter::registerAdapterDataObserver)
            booksView.bind(viewScope)
        }
        mAdapter = LibraryCategoryAdapter(this)
        adapter.stateRestorationPolicy = RecyclerView.Adapter.StateRestorationPolicy.PREVENT_WHEN_EMPTY
        setRecyclerLayout()
        binding.libraryGridRecycler.recycler.setHasFixedSize(true)
        // Root tabs retain this view, so a view-lifetime pool survives ordinary tab swaps.
        // Never share holders across view/controller recreation: LibraryHolder captures its
        // adapter, listener and Activity-backed context in the constructor.
        val recyclerPool = RecyclerView.RecycledViewPool().also {
            it.setMaxRecycledViews(R.layout.manga_grid_item, 40)
            it.setMaxRecycledViews(R.layout.manga_list_item, 40)
            it.setMaxRecycledViews(R.layout.library_category_header_item, 8)
        }
        libraryRecyclerPool = recyclerPool
        binding.libraryGridRecycler.recycler.setRecycledViewPool(recyclerPool)
        binding.libraryGridRecycler.recycler.adapter = adapter

        adapter.fastScroller = binding.fastScroller
        binding.fastScroller.controller = this
        binding.libraryGridRecycler.recycler.addOnScrollListener(scrollListener)

        binding.swipeRefresh.setStyle()

        binding.recyclerCover.setOnClickListener {
            showCategories(false)
        }
        binding.categoryRecycler.onCategoryClicked = {
            showCategories(show = false, closeSearch = true, category = it)
            scrollToHeader(it)
        }
        binding.categoryRecycler.setOnTouchListener { _, _ ->
            val searchView = searchToolbar()?.menu?.findItem(R.id.action_search)?.actionView
                ?: return@setOnTouchListener false
            val imm = activity?.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            imm!!.hideSoftInputFromWindow(searchView.windowToken, 0)
            false
        }
        setupFilterSheet()
        setUpHopper()
        setPreferenceFlows()
        LibraryUpdateJob.updateFlow.onEach(::onUpdateManga).launchIn(viewScope)
        viewScope.launchUI {
            LibraryUpdateJob.isRunningFlow(view.context).collect {
                (currentLibraryAdapter ?: adapter).getHeaderPositions().forEach {
                    val holder = (binding.libraryGridRecycler.recycler.findViewHolderForAdapterPosition(it) as? LibraryHeaderHolder) ?: return@forEach
                    val category = holder.category ?: return@forEach
                    holder.notifyStatus(LibraryUpdateJob.categoryInQueue(category.id), category)
                }
            }
        }

        elevateAppBar =
            scrollViewWith(
                binding.libraryGridRecycler.recycler,
                swipeRefreshLayout = binding.swipeRefresh,
                ignoreInsetVisibility = true,
                afterInsets = { insets ->
                    val systemInsets = insets.ignoredSystemInsets
                    // In tabbed mode the appbar carries an extra 48dp tab strip below the
                    // search toolbar; without folding that into the category overlay's top
                    // margin the overlay starts UNDER the tabs and its first ~48dp is
                    // unreachable. Use the live tabsFrameLayout visibility (matches what
                    // ExpandedAppBarLayout uses internally for height calculations).
                    val tabsHeight = if (activityBinding?.tabsFrameLayout?.isVisible == true) {
                        48.dpToPx
                    } else {
                        0
                    }
                    binding.categoryRecycler.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                        topMargin = systemInsets.top +
                            (searchToolbar()?.height ?: 0) +
                            tabsHeight +
                            12.dpToPx
                    }
                    updateSmallerViewsTopMargins()
                    binding.headerCard.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                        topMargin = systemInsets.top + 4.dpToPx
                    }
                    updateFilterSheetY()
                },
                onLeavingController = {
                    binding.headerCard.isVisible = false
                },
                liftOnScroll = ::syncLibraryToolbarBackground,
                liftOnScrollEveryFrame = true,
                onBottomNavUpdate = {
                    updateFilterSheetY()
                },
            )

        viewScope.launchUI {
            delay(50)
            updateHopperY()
        }
        setSwipeRefresh()

        ViewCompat.setWindowInsetsAnimationCallback(view, cb)

        if (selectedMangas.isNotEmpty()) {
            createActionModeIfNeeded()
        }

        if (presenter.libraryItemsToDisplay.isNotEmpty() && !isSubClass) {
            presenter.restoreLibrary()
            if (justStarted) {
                val activityBinding = activityBinding ?: return
                val bigToolbarHeight = fullAppBarHeight ?: return
                if (lastUsedCategory > 0) {
                    appBar()!!.y =
                        -bigToolbarHeight + activityBinding.cardFrame.height.toFloat()
                    appBar()!!.useSearchToolbarForMenu(true)
                }
                appBar()!!.lockYPos = true
            }
        } else {
            binding.recyclerLayout.alpha = 0f
        }
    }

    private fun updateSmallerViewsTopMargins() {
        val bigToolbarHeight = fullAppBarHeight ?: return
        val value = max(
            0,
            bigToolbarHeight + appBar()!!.y.roundToInt(),
        ) + appBar()!!.paddingTop
        if (value != binding.fastScroller.marginTop) {
            binding.fastScroller.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                topMargin = value
            }
            binding.emptyView.updatePadding(
                top = bigToolbarHeight + appBar()!!.paddingTop,
                bottom = binding.libraryGridRecycler.recycler.paddingBottom,
            )
            binding.progress.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                topMargin = (bigToolbarHeight + appBar()!!.paddingTop) / 2
            }
        }
    }

    private fun setSwipeRefresh() = with(binding.swipeRefresh) {
        setOnRefreshListener {
            isRefreshing = false
            if (booksMode) {
                updateBooksNovels()
            } else if (!LibraryUpdateJob.isRunning(context)) {
                val currentTabCategory = if (isTabbedMode) {
                    pagerAdapter?.categories?.getOrNull(binding.libraryPager.currentItem)
                } else {
                    null
                }
                when {
                    // Tabbed mode mirrors continuous's single-category behavior: pulling on a tab
                    // refreshes just that category, not the whole library. Whole-library refresh
                    // lives in the overflow menu instead.
                    currentTabCategory != null && presenter.groupType == BY_DEFAULT ->
                        updateLibrary(currentTabCategory)
                    !presenter.showAllCategories && presenter.groupType == BY_DEFAULT -> {
                        presenter.currentCategory?.let {
                            updateLibrary(it)
                        }
                    }
                    !presenter.showAllCategories -> updateCategory(0)
                    else -> updateLibrary()
                }
            }
        }
    }

    private fun setupFilterSheet() {
        binding.filterBottomSheet.filterBottomSheet.onCreate(this)
        binding.filterBottomSheet.filterBottomSheet.onBooksTypeFilterChanged = { type ->
            if (booksMode) {
                booksTypeFilter = type
                unifiedBooksView?.setTypeFilter(type)
            }
        }
        binding.filterBottomSheet.filterBottomSheet.onBooksFilterChanged = { key, state ->
            if (booksMode) unifiedBooksView?.setFilter(key, state)
        }
        binding.filterBottomSheet.filterBottomSheet.onBooksFiltersCleared = {
            if (booksMode) unifiedBooksView?.clearFilters()
        }
        binding.filterBottomSheet.filterBottomSheet.onBooksTrackerFilterChanged = { name ->
            if (booksMode) unifiedBooksView?.setTrackerFilter(name)
        }

        binding.filterBottomSheet.filterBottomSheet.onGroupClicked = {
            when (it) {
                FilterBottomSheet.ACTION_REFRESH -> onRefresh()
                FilterBottomSheet.ACTION_FILTER -> onFilterChanged()
                FilterBottomSheet.ACTION_HIDE_FILTER_TIP -> showFilterTip()
                FilterBottomSheet.ACTION_DISPLAY -> showDisplayOptions()
                FilterBottomSheet.ACTION_EXPAND_COLLAPSE_ALL -> toggleAllCategoryVisibility()
                FilterBottomSheet.ACTION_GROUP_BY -> if (!booksMode) showGroupOptions()
            }
        }
    }

    @SuppressLint("RtlHardcoded", "ClickableViewAccessibility")
    private fun setUpHopper() {
        binding.categoryHopperFrame.isVisible = false
        binding.roundedCategoryHopper.downCategory.setOnClickListener {
            jumpToNextCategory(true)
        }
        binding.roundedCategoryHopper.upCategory.setOnClickListener {
            jumpToNextCategory(false)
        }
        binding.roundedCategoryHopper.downCategory.setOnLongClickListener {
            binding.libraryGridRecycler.recycler.scrollToPosition(adapter.itemCount - 1)
            true
        }
        binding.roundedCategoryHopper.upCategory.setOnLongClickListener {
            binding.libraryGridRecycler.recycler.smoothScrollToTop()
            true
        }
        binding.roundedCategoryHopper.categoryButton.setOnClickListener {
            if (booksMode) {
                scrollToHeader(0)
                return@setOnClickListener
            }
            val items = presenter.categories.map { category ->
                MaterialMenuSheet.MenuSheetItem(
                    category.order,
                    text = category.name +
                        if (adapter.showNumber && adapter.itemsPerCategory[category.id] != null) {
                            " (${adapter.itemsPerCategory[category.id]})"
                        } else {
                            ""
                        },
                )
            }
            if (items.isEmpty()) return@setOnClickListener
            MaterialMenuSheet(
                activity!!,
                items,
                it.context.getString(MR.strings.jump_to_category),
                activeCategory,
                300.dpToPx,
            ) { _, item ->
                scrollToHeader(item)
                true
            }.show()
        }
        catGestureDetector = GestureDetector(binding.root.context, LibraryCategoryGestureDetector(this))

        binding.roundedCategoryHopper.categoryButton.setOnLongClickListener {
            when (preferences.hopperLongPressAction().get()) {
                5 -> openRandomManga(true)
                4 -> openRandomManga(false)
                3 -> showGroupOptions()
                2 -> showDisplayOptions()
                1 -> if (canCollapseOrExpandCategory() != null) {
                    toggleAllCategoryVisibility()
                }
                else -> if (!isSubClass) {
                    searchToolbar()?.menu?.performIdentifierAction(
                        R.id.action_search,
                        0,
                    )
                }
            }
            true
        }

        val gravityPref = if (!hasMovedHopper) {
            Random.nextInt(0..2)
        } else {
            preferences.hopperGravity().get()
        }
        hideHopper(preferences.hideHopper().get())
        binding.categoryHopperFrame.updateLayoutParams<CoordinatorLayout.LayoutParams> {
            gravity = Gravity.TOP or when (gravityPref) {
                0 -> Gravity.LEFT
                2 -> Gravity.RIGHT
                else -> Gravity.CENTER
            }
        }
        hopperGravity = gravityPref

        val gestureDetector = GestureDetector(binding.root.context, LibraryGestureDetector(this))
        with(binding.roundedCategoryHopper) {
            listOf(categoryHopperLayout, upCategory, downCategory, categoryButton).forEach {
                it.setOnTouchListener { _, event ->
                    if (event?.action == MotionEvent.ACTION_DOWN) {
                        animatorSet?.end()
                    }
                    if (event?.action == MotionEvent.ACTION_UP) {
                        val result = gestureDetector.onTouchEvent(event)
                        if (!result) {
                            binding.categoryHopperFrame.animate().setDuration(150L).translationX(0f)
                                .start()
                        }
                        result
                    } else {
                        gestureDetector.onTouchEvent(event)
                    }
                }
            }
        }
    }

    fun handleGeneralEvent(event: MotionEvent) {
        if (presenter.showAllCategories) return
        if (event.action == MotionEvent.ACTION_UP || event.action == MotionEvent.ACTION_CANCEL) {
            val result = catGestureDetector?.onTouchEvent(event) ?: false
            if (!result && binding.libraryGridRecycler.recycler.translationX != 0f) {
                binding.libraryGridRecycler.recycler.animate().setDuration(150L)
                    .translationX(0f)
                    .start()
            }
        } else {
            catGestureDetector?.onTouchEvent(event)
        }
    }

    open fun updateHopperY(windowInsets: WindowInsetsCompat? = null) {
        val view = view ?: return
        val insets = windowInsets ?: view.rootWindowInsetsCompat
        val bottomNav = if (isSubClass) null else activityBinding?.bottomNav
        val listOfYs = mutableListOf(
            binding.filterBottomSheet.filterBottomSheet.y,
            bottomNav?.y ?: binding.filterBottomSheet.filterBottomSheet.y,
        )
        val insetBottom = insets?.getInsets(systemBars())?.bottom ?: 0
        if (!preferences.autohideHopper().get() || bottomNav == null) {
            listOfYs.add(view.height - (insetBottom).toFloat())
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && insets?.isImeVisible() == true) {
            val insetKey = insets.getInsets(ime() or systemBars()).bottom
            listOfYs.add(view.height - (insetKey).toFloat())
        }
        binding.categoryHopperFrame.y = -binding.categoryHopperFrame.height +
            (listOfYs.minOrNull() ?: binding.filterBottomSheet.filterBottomSheet.y) +
            hopperOffset +
            binding.libraryGridRecycler.recycler.translationY
        if (view.height - insetBottom < binding.categoryHopperFrame.y) {
            binding.jumperCategoryText.translationY =
                -(binding.categoryHopperFrame.y - (view.height - insetBottom)) +
                binding.libraryGridRecycler.recycler.translationY
        } else {
            binding.jumperCategoryText.translationY = binding.libraryGridRecycler.recycler.translationY
        }
    }

    fun resetHopperY() {
        hopperOffset = 0f
    }

    fun hideHopper(hide: Boolean) {
        if (booksMode) {
            updateBooksEmptyState()
            return
        }
        binding.categoryHopperFrame.isVisible = !singleCategory && !hide && !isTabbedMode
        binding.jumperCategoryText.isVisible = !hide
    }

    fun jumpToNextCategory(next: Boolean): Boolean {
        if (booksMode) {
            binding.libraryGridRecycler.recycler.scrollToPosition(
                if (next) (currentLibraryAdapter?.itemCount ?: 1) - 1 else 0,
            )
            return true
        }
        val category = getVisibleHeader() ?: return false
        if (presenter.showAllCategories) {
            if (!next) {
                val fPosition = binding.libraryGridRecycler.recycler.findFirstVisibleItemPosition()
                if (fPosition > adapter.currentItems.indexOf(category)) {
                    scrollToHeader(category.category.order)
                    return true
                }
            }
            val newOffset = adapter.headerItems.indexOf(category) + (if (next) 1 else -1)
            return if (if (!next) newOffset > -1 else newOffset < adapter.headerItems.size) {
                val newCategory = (adapter.headerItems[newOffset] as LibraryHeaderItem).category
                val newOrder = newCategory.order
                scrollToHeader(newOrder)
                showCategoryText(newCategory.name)
                true
            } else {
                binding.libraryGridRecycler.recycler.scrollToPosition(if (next) adapter.itemCount - 1 else 0)
                true
            }
        } else {
            val newOffset =
                presenter.categories.indexOfFirst { presenter.currentCategoryId == it.id } +
                    (if (next) 1 else -1)
            if (if (!next) {
                newOffset > -1
            } else {
                    newOffset < presenter.categories.size
                }
            ) {
                val newCategory = presenter.categories[newOffset]
                val newOrder = newCategory.order
                scrollToHeader(newOrder)
                showCategoryText(newCategory.name)
                hopperAnimation?.cancel()
                hopperOffset = 0f
                updateHopperY()
                return true
            }
        }
        return false
    }

    fun visibleHeaderHolder(): LibraryHeaderHolder? {
        return currentLibraryAdapter?.getHeaderPositions()?.firstOrNull()?.let {
            binding.libraryGridRecycler.recycler.findViewHolderForAdapterPosition(it) as? LibraryHeaderHolder
        }
    }

    private fun getHeader(firstCompletelyVisible: Boolean = false): LibraryHeaderItem? {
        val position = if (firstCompletelyVisible) {
            binding.libraryGridRecycler.recycler.findFirstCompletelyVisibleItemPosition()
        } else {
            -1
        }
        if (position > 0) {
            when (val item = currentLibraryAdapter?.getItem(position)) {
                is LibraryHeaderItem -> return item
                is LibraryItem -> return item.header
            }
        } else {
            val fPosition = binding.libraryGridRecycler.recycler.findFirstVisibleItemPosition()
            when (val item = currentLibraryAdapter?.getItem(fPosition)) {
                is LibraryHeaderItem -> return item
                is LibraryItem -> return item.header
            }
        }
        return null
    }

    private fun getVisibleHeader(): LibraryHeaderItem? {
        val fPosition = binding.libraryGridRecycler.recycler.findFirstVisibleItemPosition()
        val activeAdapter = currentLibraryAdapter ?: return null
        when (val item = activeAdapter.getItem(fPosition)) {
            is LibraryHeaderItem -> return item
            is LibraryItem -> return item.header
        }
        return activeAdapter.headerItems.firstOrNull() as? LibraryHeaderItem
    }

    private fun anchorView(): View {
        return if (binding.categoryHopperFrame.isVisible) {
            binding.categoryHopperFrame
        } else {
            binding.filterBottomSheet.filterBottomSheet
        }
    }

    /** Pull-to-refresh in Books & novels updates every library novel, not the Comics library. */
    private fun updateBooksNovels() {
        val books = unifiedBooksView ?: return
        val novels = books.allNovels()
        if (novels.isEmpty()) {
            books.refresh()
            return
        }
        val position = (currentLibraryAdapter ?: return).getHeaderPositions().firstOrNull()
        if (position != null && !books.isGrouped) {
            // One section: reuse its header so the refresh button spins with the job.
            updateCategory(position)
            return
        }
        val category = books.category
        LibraryUpdateJob.startNow(view?.context ?: return, category, mangaToUse = novels)
        snack?.dismiss()
        snack = view?.snack(MR.strings.updating_library) {
            anchorView = anchorView()
            this.view.elevation = 15f.dpToPx
        }
    }

    private fun updateLibrary(category: Category? = null) {
        val view = view ?: return
        LibraryUpdateJob.startNow(view.context, category)
        snack = view.snack(MR.strings.updating_library) {
            anchorView = anchorView()
            this.view.elevation = 15f.dpToPx
            setAction(MR.strings.cancel) {
                LibraryUpdateJob.stop(context)
                viewScope.launchUI {
                    NotificationReceiver.dismissNotification(
                        context,
                        Notifications.ID_LIBRARY_PROGRESS,
                    )
                }
            }
        }
    }

    private fun setRecyclerLayout() {
        with(binding.libraryGridRecycler.recycler) {
            val bottomNav = if (isSubClass) null else activityBinding?.bottomNav
            viewScope.launchUI {
                updatePaddingRelative(
                    bottom = 50.dpToPx + (bottomNav?.height ?: 0),
                )
            }
            useStaggered(preferences, uiPreferences)
            if (libraryLayout == LibraryItem.LAYOUT_LIST) {
                spanCount = 1
                updatePaddingRelative(
                    start = 0,
                    end = 0,
                )
            } else {
                setGridSize(preferences)
                updatePaddingRelative(
                    start = 5.dpToPx,
                    end = 5.dpToPx,
                )
            }
            (manager as? GridLayoutManager)?.spanSizeLookup = object : GridLayoutManager.SpanSizeLookup() {
                override fun getSpanSize(position: Int): Int {
                    if (libraryLayout == LibraryItem.LAYOUT_LIST) return managerSpanCount
                    val item = this@LibraryController.currentLibraryAdapter?.getItem(position)
                    return if (item is LibraryHeaderItem || item is SearchGlobalItem || item is LibraryPlaceholderItem) {
                        managerSpanCount
                    } else {
                        1
                    }
                }
            }
        }
    }

    @SuppressLint("NotifyDataSetChanged")
    private fun setPreferenceFlows() {
        listOf(
            preferences.libraryLayout(),
            uiPreferences.uniformGrid(),
            preferences.gridSize(),
            preferences.useStaggeredGrid(),
        ).forEach {
            it.changes()
                .drop(1)
                .onEach {
                    reattachAdapter()
                }
                .launchIn(viewScope)
        }
        preferences.libraryDisplayMode().changes()
            .drop(1)
            .onEach {
                reconcileDisplaySurface()
                presenter.updateLibrary()
            }
            .launchIn(viewScope)
        preferences.librarySearchAcrossTabs().changes()
            .drop(1)
            .onEach { applyTabbedSearchVisibility() }
            .launchIn(viewScope)
        preferences.hideStartReadingButton().register()
        uiPreferences.outlineOnCovers().register { value ->
            adapter.showOutline = value
            unifiedBooksView?.libraryAdapter?.apply {
                showOutline = value
                notifyDataSetChanged()
            }
        }
        // Pushes to mAdapter (continuous) via register's notifyDataSetChanged; also fan out to every
        // live pager page and refresh the tab strip so the badge honors the toggle in tabbed mode.
        preferences.categoryNumberOfItems().register {
            adapter.showNumber = it
            unifiedBooksView?.libraryAdapter?.apply {
                showNumber = it
                notifyDataSetChanged()
            }
            pagerAdapter?.forEachPage { pageAdapter, _ ->
                pageAdapter.showNumber = it
                pageAdapter.notifyDataSetChanged()
            }
            if (isTabbedMode) refreshTabStrip()
        }
    }

    @SuppressLint("NotifyDataSetChanged")
    private fun <T> Preference<T>.register(onChanged: ((T) -> Unit)? = null) {
        changes()
            .drop(1)
            .onEach {
                onChanged?.invoke(it)
                adapter.notifyDataSetChanged()
            }
            .launchIn(viewScope)
    }

    override fun onChangeStarted(handler: ControllerChangeHandler, type: ControllerChangeType) {
        android.os.Trace.beginSection(
            if (type.isEnter) "Epigraph/LibraryController.onChangeStarted.enter"
            else "Epigraph/LibraryController.onChangeStarted.exit",
        )
        try {
            onChangeStartedInner(handler, type)
        } finally {
            android.os.Trace.endSection()
        }
    }

    private fun onChangeStartedInner(handler: ControllerChangeHandler, type: ControllerChangeType) {
        super.onChangeStarted(handler, type)
        when (type) {
            ControllerChangeType.PUSH_ENTER -> {
                // Initial creation; selectTab follows up with onTabActivated → onSetupLocalChrome.
                // FilteredLibraryController is pushed outside the root-tab host and therefore
                // does not receive a root activation callback.
                if (isSubClass) {
                    rootUiActive = true
                    presenter.setUiActive(true)
                }
            }
            ControllerChangeType.POP_ENTER -> {
                // Pop back from MangaDetails etc. Refresh library data, then re-wire the
                // local chrome via onTabActivated.
                rootUiActive = true
                presenter.setUiActive(true)
                presenter.updateLibrary()
                unifiedBooksView?.reload()
                isPoppingIn = true
                onTabActivated()
            }
            ControllerChangeType.PUSH_EXIT, ControllerChangeType.POP_EXIT -> {
                rootUiActive = false
                presenter.setUiActive(false)
                // Pushed-over: drop out of menu dispatch so our items don't stack on top of
                // the pushed controller's. Each ported controller wires its own local
                // appBar via onSetupLocalChrome; we don't touch chrome here.
                setOptionsMenuHidden(true)
                saveStaggeredState()
                updateFilterSheetY()
                closeTip()
                if (binding.filterBottomSheet.filterBottomSheet.sheetBehavior.isHidden()) {
                    binding.filterBottomSheet.filterBottomSheet.isInvisible = true
                }
            }
        }
    }

    override fun onChangeEnded(
        changeHandler: ControllerChangeHandler,
        changeType: ControllerChangeType,
    ) {
        super.onChangeEnded(changeHandler, changeType)
        if (isPoppingIn) {
            isPoppingIn = false
            tempItems?.let { onNextLibraryUpdate(it) }
            tempItems = null
        }
        // Pop-back from manga-details while already on the Library tab: no tab swap fires, so
        // drain any handed-off "Search library" query here once chrome is wired.
        if (changeType.isEnter) consumePendingLibrarySearch()
    }

    /**
     * Called when the user swaps to the Library tab via the bottom nav. Wires up the
     * local appBar via [onSetupLocalChrome] and flips the view tree to match the display
     * mode. Mirrors `onChangeStarted(PUSH_ENTER)` for tab swaps, which bypass Conductor's
     * lifecycle because the controller view stays attached across swaps.
     */
    override fun onTabActivated() {
        rootUiActive = true
        presenter.setUiActive(true)
        if (!isBindingInitialized) return
        binding.filterBottomSheet.filterBottomSheet.isVisible = true
        binding.recyclerCover.isClickable = false
        binding.recyclerCover.isFocusable = false
        singleCategory = presenter.categories.size <= 1
        if (binding.libraryGridRecycler.recycler.manager is StaggeredGridLayoutManager && staggeredBundle != null) {
            binding.libraryGridRecycler.recycler.manager.onRestoreInstanceState(staggeredBundle)
            staggeredBundle = null
        }
        // onSetupLocalChrome below owns the one tab-strip/mini-bar refresh for activation.
        // Avoid doing it here and then immediately repeating the same TabLayout work.
        reconcileDisplaySurface(refreshChrome = false)
        // BaseController.onChangeStarted fires onSetupLocalChrome on push/pop, but tab
        // swaps go through RootTabsController.selectTab → onTabActivated and bypass
        // Conductor's lifecycle. Wire chrome explicitly here.
        onSetupLocalChrome()
        pendingInactiveLibraryUpdate?.let { pending ->
            pendingInactiveLibraryUpdate = null
            onNextLibraryUpdate(pending.items, pending.freshStart)
        }
        // Drain a query handed off from another screen now that the menu/search bar exist.
        consumePendingLibrarySearch()
    }

    /**
     * Called when the user swaps away from the Library tab. Release Library-internal
     * state (filter sheet, staggered scroll). The incoming tab's [onSetupLocalChrome]
     * sets up its own appBar — nothing for us to undo.
     */
    override fun onTabDeactivated() {
        rootUiActive = false
        presenter.setUiActive(false)
        if (!isBindingInitialized) return
        saveStaggeredState()
        updateFilterSheetY()
        closeTip()
        if (binding.filterBottomSheet.filterBottomSheet.sheetBehavior.isHidden()) {
            binding.filterBottomSheet.filterBottomSheet.isInvisible = true
        }
    }

    /**
     * Pager-page-settle callback for tabbed mode. Updates the active category, records
     * the last-used category preference, and snaps the appbar to the new page's scroll
     * offset so the user lands at the top of the freshly-selected tab.
     */
    private fun onLibraryPageSelected(position: Int, visibleCats: List<Category>) {
        val target = visibleCats.getOrNull(position) ?: return
        if (target.order != activeCategory) {
            activeCategory = target.order
            setActiveCategory()
            if (!isSubClass) preferences.lastUsedCategory().set(target.order)
        }
        pagerAdapter?.adapterForPosition(position)?.let(::applySelectionStateTo)
        pagerAdapter?.recyclerForPosition(position)?.let { pageRecycler ->
            pageRecycler.stopScroll()
            appBar()?.let { appBar ->
                val offset = pageRecycler.computeVerticalScrollOffset()
                if (offset == 0) {
                    appBar.y = 0f
                    appBar.updateAppBarAfterY(pageRecycler)
                    pageRecycler.post {
                        if (activeCategory == target.order) {
                            appBar.updateAppBarAfterY(pageRecycler)
                            syncPageToolbarBackground(pageRecycler)
                        }
                    }
                    syncPageToolbarBackground(pageRecycler)
                } else {
                    val pinnedY = -appBar.height.toFloat() +
                        appBar.attrToolbarHeight + appBar.paddingTop + 48.dpToPx
                    appBar.y = pinnedY
                    appBar.updateAppBarAfterY(pageRecycler)
                    pageRecycler.post {
                        if (activeCategory == target.order) {
                            appBar.updateAppBarAfterY(pageRecycler)
                            syncPageToolbarBackground(pageRecycler)
                        }
                    }
                    syncPageToolbarBackground(pageRecycler)
                }
            }
        }
    }

    override fun onActivityResumed(activity: Activity) {
        super.onActivityResumed(activity)
        if (!isBindingInitialized) return
        updateFilterSheetY()
        if (observeLater) {
            presenter.updateLibrary()
            unifiedBooksView?.reload()
        }
        reconcileDisplaySurface()
        consumePendingLibrarySearch()
    }

    override fun onActivityPaused(activity: Activity) {
        super.onActivityPaused(activity)
        observeLater = true
    }

    override fun onDestroyView(view: View) {
        rootUiActive = false
        presenter.setUiActive(false)
        pendingInactiveLibraryUpdate = null
        destroyActionModeIfNeeded()
        if (isBindingInitialized) {
            booksAdapterObserver?.let { observer ->
                unifiedBooksView?.libraryAdapter?.unregisterAdapterDataObserver(observer)
            }
            booksAdapterObserver = null
            unifiedBooksView?.cancel()
            binding.libraryGridRecycler.recycler.removeOnScrollListener(scrollListener)
            binding.libraryGridRecycler.recycler.adapter = null
            binding.fastScroller.controller = null
            // appBar owns the pager listener installed via applyTabs and detaches it on
            // clearTabs / next applyTabs; no manual detach needed here.
            binding.libraryPager.adapter = null
        }
        pagerAdapter = null
        libraryRecyclerPool?.clear()
        libraryRecyclerPool = null
        displaySheet?.dismissSafely()
        displaySheet = null
        mAdapter = null
        unifiedBooksView = null
        booksMode = false
        booksModeReconciledForView = false
        booksRelinkId = null
        // Force the next reconcile to reapply the tree: a recreated view resets the recyclers to
        // their XML default visibility, so a stale tracker would skip the flip they now need.
        currentDisplaySurface = null
        saveStaggeredState()

        showAllCategoriesView?.let {
            (searchToolbar()?.searchView as? MiniSearchView)?.removeSearchModifierIcon(it)
        }
        // The icon lives in this view's search bar; the next view needs its own.
        showAllCategoriesView = null
        super.onDestroyView(view)
    }

    // A view recreation keeps the controller and this field. Process death keeps only this bundle,
    // and without it seedSearchFromState would close the search the toolbar just reopened.
    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_QUERY, query)
    }

    override fun onRestoreInstanceState(savedInstanceState: Bundle) {
        super.onRestoreInstanceState(savedInstanceState)
        query = savedInstanceState.getString(STATE_QUERY).orEmpty()
    }

    open fun onNextLibraryUpdate(mangaMap: List<LibraryItem>, freshStart: Boolean = false) {
        if (!rootUiActive) {
            pendingInactiveLibraryUpdate = PendingLibraryUpdate(mangaMap, freshStart)
            return
        }
        if (isPoppingIn) {
            tempItems = mangaMap
            return
        }
        view ?: return
        destroyActionModeIfNeeded()
        if (booksMode) {
            // A background Comics update must not replace the Books state, but Books still uses
            // the exact same EmptyView component and background as Comics.
            updateBooksEmptyState()
        } else if (mangaMap.isNotEmpty()) {
            if (!binding.progress.isVisible) {
                (activity as? MainActivity)?.showNotificationPermissionPrompt()
            }
            binding.emptyView.hide()
        } else {
            binding.emptyView.show(
                Icons.Filled.HeartBroken,
                if (hasActiveFilters) {
                    MR.strings.no_matches_for_filters
                } else {
                    MR.strings.library_is_empty_add_from_browse
                },
                if (!hasActiveFilters) {
                    listOf(
                        EmptyView.Action(MR.strings.getting_started_guide) {
                            activity?.showHelpDialog(MR.strings.getting_started_guide, MR.strings.getting_started_guide_info)
                        },
                    )
                } else {
                    emptyList()
                },
            )
        }
        // When the tabbed pager is the target surface (pref tabbed, >1 category, not flattened or
        // in sub-class picker), the per-tab pager adapters own the data; mAdapter (continuous) MUST
        // stay empty so its hidden recycler can't leak categories+headers through during conductor's
        // hardware-accelerated push animation. Gate on the PREFERENCE-derived target, not the live
        // `libraryPager.isVisible` flag: an update interleaved with a resume/tab-activate could land
        // while the pager's visibility is mid-flip, and the live flag would momentarily read false,
        // populating + showing the continuous recycler in tabbed mode — that was the lib-flash.
        // targetDisplaySurface already folds in single-category, flatten-on-search, and sub-class.
        adapter.setItems(if (targetDisplaySurface == DisplaySurface.TABBED) emptyList() else mangaMap)
        if (mangaMap.isNotEmpty() && !booksMode && targetDisplaySurface != DisplaySurface.TABBED) {
            playLibraryEntryOnce(binding.libraryGridRecycler.recycler)
        }
        if (binding.libraryGridRecycler.recycler.translationX != 0f) {
            val time = binding.root.resources.getInteger(
                AR.integer.config_shortAnimTime,
            ).toLong()
            viewScope.launchUI {
                delay(time / 2)
                binding.libraryGridRecycler.recycler.translationX = 0f
            }
        }
        singleCategory = presenter.categories.size <= 1

        binding.progress.isVisible = false
        (activity as? MainActivity)?.releaseSplash()

        if (!freshStart) {
            justStarted = false
        } // else binding.recyclerLayout.alpha = 1f
        if (binding.recyclerLayout.alpha == 0f) {
            binding.recyclerLayout.animate().alpha(1f).setDuration(500).start()
        }
        if (justStarted && freshStart && !isSubClass) {
            val activeC = activeCategory
            scrollToHeader(activeCategory)
            binding.libraryGridRecycler.recycler.post {
                if (isControllerVisible) {
                    appBar()?.y = 0f
                    appBar()?.updateAppBarAfterY(binding.libraryGridRecycler.recycler)
                    if (activeC > 0) {
                        appBar()?.useSearchToolbarForMenu(true)
                    }
                }
            }

            if (binding.libraryGridRecycler.recycler.manager is StaggeredGridLayoutManager && isControllerVisible) {
                staggeredObserver = ViewTreeObserver.OnGlobalLayoutListener {
                    binding.libraryGridRecycler.recycler.postOnAnimation {
                        if (!isControllerVisible) return@postOnAnimation
                        scrollToHeader(activeC, false)
                        appBar()?.y = 0f
                        appBar()?.updateAppBarAfterY(binding.libraryGridRecycler.recycler)
                        if (activeC > 0) {
                            appBar()?.useSearchToolbarForMenu(true)
                        }
                    }
                }
                binding.libraryGridRecycler.recycler.viewTreeObserver.addOnGlobalLayoutListener(staggeredObserver)
                viewScope.launchUI {
                    delay(500)
                    removeStaggeredObserver()
                    if (!isControllerVisible) return@launchUI
                    if (activeC > 0) {
                        appBar()?.useSearchToolbarForMenu(true)
                    }
                }
            }
        }
        if (isControllerVisible) {
            appBar()?.lockYPos = false
        }
        binding.libraryGridRecycler.recycler.post {
            elevateAppBar(binding.libraryGridRecycler.recycler.canScrollVertically(-1))
            setActiveCategory()
        }

        binding.categoryHopperFrame.isVisible =
            !booksMode && !singleCategory && !preferences.hideHopper().get() && !isTabbedMode
        if (isTabbedMode) {
            val visibleCats = visibleTabCategories()
            // Compare ids so reorder/add/remove forces a full view-tree rebuild — refreshAll
            // does NOT update pagerAdapter.categories, so its captured indices would map to the
            // wrong categories after a reorder.
            val currentCats = pagerAdapter?.categories.orEmpty()
            val categoriesChanged = currentCats.map { it.id } != visibleCats.map { it.id }
            if (visibleCats.size <= 1 || presenter.forceShowAllCategories || categoriesChanged) {
                // Force the tree to reapply: a category reorder/add/remove keeps the surface TABBED,
                // so the surface tracker alone would skip the pager rebind it needs.
                reconcileDisplaySurface(forceRebuild = true)
            } else {
                pagerAdapter?.refreshAll()
                // Refresh the tab strip so labels + count badges reflect the new data.
                refreshTabStrip()
            }
        }
        adapter.isLongPressDragEnabled = canDrag()
        binding.categoryRecycler.setCategories(
            presenter.categories,
            if (adapter.showNumber) {
                adapter.itemsPerCategory
            } else {
                emptyMap()
            },
        )
        with(binding.filterBottomSheet.root) {
            viewScope.launch {
                checkForManhwa(presenter.sourceManager)
            }
            updateGroupTypeButton(presenter.groupType)
            setExpandText(canCollapseOrExpandCategory())
        }
        if (shouldScrollToTop) {
            binding.libraryGridRecycler.recycler.scrollToPosition(0)
            shouldScrollToTop = false
        }
        if (isControllerVisible) {
            binding.headerTitle.setOnClickListener {
                val recycler = binding.libraryGridRecycler.recycler
                if (booksMode) {
                    scrollToHeader(0)
                } else if (!singleCategory) {
                    showCategories(recycler.translationY == 0f)
                }
            }
            if (!hasMovedHopper && isAnimatingHopper == null) {
                showSlideAnimation()
            }
            setSubtitle()
            showMiniBar()
        }
        updateHopperAlpha()
        if (booksMode) {
            binding.headerCard.isVisible = showCategoryInTitle
            binding.headerTitle.text = booksHeaderName()
            updateBooksEmptyState()
        }
        val isSingleCategory = !presenter.showAllCategories && !presenter.forceShowAllCategories
        val context = binding.roundedCategoryHopper.root.context
        binding.roundedCategoryHopper.upCategory.setImageDrawable(
            context.contextCompatDrawable(
                if (isSingleCategory) {
                    R.drawable.ic_arrow_start_24dp
                } else {
                    R.drawable.ic_expand_less_24dp
                },
            ),
        )
        binding.roundedCategoryHopper.downCategory.setImageDrawable(
            context.contextCompatDrawable(
                if (isSingleCategory) {
                    R.drawable.ic_arrow_end_24dp
                } else {
                    R.drawable.ic_expand_more_24dp
                },
            ),
        )
        binding.roundedCategoryHopper.categoryButton.setImageDrawable(
            context.contextCompatDrawable(
                LibraryGroup.groupTypeDrawableRes(presenter.groupType),
            ),
        )
    }

    private data class PendingLibraryUpdate(
        val items: List<LibraryItem>,
        val freshStart: Boolean,
    )

    private fun showSlideAnimation() {
        isAnimatingHopper = true
        val slide = 25f.dpToPx
        val animatorSet = AnimatorSet()
        this.animatorSet = animatorSet
        val animations = listOf(
            slideAnimation(0f, slide, 200),
            slideAnimation(slide, -slide),
            slideAnimation(-slide, slide),
            slideAnimation(slide, -slide),
            slideAnimation(-slide, 0f, 233),
        )
        animatorSet.playSequentially(animations)
        animatorSet.startDelay = 1250
        animatorSet.doOnEnd {
            binding.categoryHopperFrame.translationX = 0f
            isAnimatingHopper = false
            this.animatorSet = null
        }
        animatorSet.start()
    }

    private fun slideAnimation(from: Float, to: Float, duration: Long = 400): ObjectAnimator {
        return ObjectAnimator.ofFloat(binding.categoryHopperFrame, View.TRANSLATION_X, from, to)
            .setDuration(duration)
    }

    open fun showCategories(show: Boolean, closeSearch: Boolean = false, category: Int = -1) {
        binding.recyclerCover.isClickable = show
        binding.recyclerCover.isFocusable = show
        // Operate on this controller's own local appBar.
        val localAppBar = binding.appBar
        (activity as? MainActivity)?.reEnableBackPressedCallBack()
        if (show && !localAppBar.compactSearchMode && localAppBar.useLargeToolbar) {
            localAppBar.compactSearchMode = localAppBar.useLargeToolbar && show
            if (localAppBar.compactSearchMode) {
                mainRecycler.requestApplyInsets()
                localAppBar.y = 0f
                localAppBar.updateAppBarAfterY(mainRecycler)
            }
        } else if (!show && localAppBar.compactSearchMode && localAppBar.useLargeToolbar &&
            (resources?.configuration?.screenHeightDp ?: 0) >= 600
        ) {
            localAppBar.compactSearchMode = false
            mainRecycler.requestApplyInsets()
        }
        if (closeSearch) {
            searchToolbar()?.searchItem?.collapseActionView()
        }
        val full = binding.categoryRecycler.height.toFloat() + binding.categoryRecycler.marginTop
        val translateY = if (show) full else 0f
        binding.libraryGridRecycler.recycler.animate().translationY(translateY).apply {
            setUpdateListener {
                appBar()?.updateAppBarAfterY(binding.libraryGridRecycler.recycler)
                updateHopperY()
            }
        }.start()
        // In tabbed mode the libraryGridRecycler is hidden; the visible content is the
        // libraryPager. Without translating the pager too, the all-categories overlay
        // would be invisible (Z-order: pager sits on top of category_recycler in the
        // FrameLayout) AND its scroll wouldn't work because the pager would intercept
        // touches across the whole screen. Animate both — only the visible one shifts
        // visually but updating both keeps the two layouts consistent.
        if (binding.libraryPager.isVisible) {
            binding.libraryPager.animate().translationY(translateY).start()
        }
        binding.recyclerShadow.animate().translationY(translateY - 8.dpToPx).start()
        binding.recyclerCover.animate().translationY(translateY).start()
        binding.recyclerCover.animate().alpha(if (show) 0.75f else 0f).start()
        appBar()?.updateAppBarAfterY(binding.libraryGridRecycler.recycler)
        binding.swipeRefresh.isEnabled = !show
        setSubtitle()
        binding.categoryRecycler.isInvisible = !show
        if (show) {
            // Pull the category overlay above the pager / grid recycler / cover so its
            // child views actually receive scroll/click touches. bringToFront only
            // mutates Z-order within the FrameLayout, so the appbar still sits above.
            binding.categoryRecycler.bringToFront()
            binding.recyclerCover.bringToFront()
            binding.categoryRecycler.post {
                binding.categoryRecycler.scrollToCategory(activeCategory)
            }
            binding.fastScroller.hideScrollbar()
            elevateAppBar(false)
            binding.filterBottomSheet.filterBottomSheet.sheetBehavior?.hide()
        } else {
            val notAtTop = binding.libraryGridRecycler.recycler.canScrollVertically(-1)
            elevateAppBar((notAtTop || category > 0) && category != 0)
        }
    }

    fun scrollToCategory(category: Category?) {
        if (category != null && activeCategory != category.order) {
            scrollToHeader(category.order)
        }
    }

    private fun scrollToHeader(pos: Int, removeObserver: Boolean = true) {
        if (removeObserver) {
            removeStaggeredObserver()
        }
        if (booksMode) {
            val activeAdapter = currentLibraryAdapter ?: return
            val headerPosition = activeAdapter.indexOf(0)
            if (headerPosition >= 0) {
                binding.libraryGridRecycler.recycler.scrollToPositionWithOffset(headerPosition, 0)
                binding.headerTitle.text = (activeAdapter.getItem(headerPosition) as? LibraryHeaderItem)
                    ?.category?.name ?: booksCategoryName()
                setSubtitle()
            }
            return
        }
        if (!presenter.showAllCategories) {
            shouldScrollToTop = true
            presenter.switchSection(pos)
            activeCategory = pos
            setActiveCategory()
            return
        }
        val headerPosition = mAdapter?.indexOf(pos) ?: return
        if (headerPosition > -1) {
            val activityBinding = activityBinding ?: return
            val index = adapter.headerItems.indexOf(adapter.getItem(headerPosition))
            val appbarOffset = if (index <= 0) 0 else -fullAppBarHeight!! + activityBinding.cardFrame.height
            val previousHeader = adapter.headerItems.getOrNull(index - 1) as? LibraryHeaderItem
            binding.libraryGridRecycler.recycler.scrollToPositionWithOffset(
                headerPosition,
                (
                    when {
                        headerPosition == 0 -> 0
                        previousHeader?.category?.isHidden == true -> (-3).dpToPx
                        else -> (-30).dpToPx
                    }
                    ) + appbarOffset,
            )
            (adapter.getItem(headerPosition) as? LibraryHeaderItem)?.category?.let {
                saveActiveCategory(it)
            }
            activeCategory = pos
            if (!isSubClass) {
                preferences.lastUsedCategory().set(pos)
            }
            binding.libraryGridRecycler.recycler.post {
                if (isControllerVisible) {
                    appBar()!!.y = 0f
                    appBar()!!.updateAppBarAfterY(binding.libraryGridRecycler.recycler)
                }
            }
        }
    }

    private fun onRefresh() {
        if (booksMode) {
            unifiedBooksView?.refresh()
            return
        }
        showCategories(false)
        presenter.updateLibrary()
        destroyActionModeIfNeeded()
    }

    /**
     * Called when a filter is changed.
     */
    private fun onFilterChanged() {
        if (booksMode) {
            unifiedBooksView?.refresh()
            destroyActionModeIfNeeded()
            return
        }
        presenter.requestFilterUpdate()
        destroyActionModeIfNeeded()
    }

    /**
     * The fast scroller reads its bubble text from the adapter it saw when it was attached. Books
     * and Comics swap adapters on the same list, so point it at the one showing now; the detached
     * one has no list and crashes when asked for a bubble.
     */
    private fun syncFastScrollerAdapter() {
        binding.fastScroller.setBubbleTextCreator(
            binding.libraryGridRecycler.recycler.adapter as? LibraryCategoryAdapter,
        )
    }

    private fun reattachAdapter() {
        libraryLayout = preferences.libraryLayout().get()
        setRecyclerLayout()
        val position = binding.libraryGridRecycler.recycler.findFirstVisibleItemPosition()
        binding.libraryGridRecycler.recycler.adapter = currentLibraryAdapter ?: adapter
        syncFastScrollerAdapter()
        binding.libraryGridRecycler.recycler.scrollToPositionWithOffset(position, 0)
        if (isTabbedMode) pagerAdapter?.reattachAll()
    }

    fun search(query: String?): Boolean {
        val q = query ?: ""
        if (booksMode) {
            this.query = q
            unifiedBooksView?.setQuery(q)
            // Books has its own adapter, so it needs its own "Search globally" header.
            unifiedBooksView?.libraryAdapter?.let { booksAdapter ->
                if (q.isNotBlank()) {
                    booksSearchItem.string = q
                    if (booksAdapter.scrollableHeaders.isEmpty()) {
                        booksAdapter.addScrollableHeader(booksSearchItem)
                    } else {
                        // An unchanged filter result skips updateDataSet, so rebind the label here.
                        val position = booksAdapter.getGlobalPositionOf(booksSearchItem)
                        if (position >= 0) booksAdapter.notifyItemChanged(position)
                    }
                } else if (booksAdapter.scrollableHeaders.isNotEmpty()) {
                    booksAdapter.removeAllScrollableHeaders()
                }
            }
            return true
        }
        val singleMode = isInSingleCategoryMode
        val previous = comicsQuery
        comicsQuery = q
        this.query = q

        // forceShowAllCategories transitions only fire on the blank ↔ non-blank edge. Only rebuild
        // the library when the flag actually flips: in tabbed mode with flatten OFF it stays false,
        // so an unconditional updateLibrary() would needlessly re-section the whole library (and risk
        // momentarily exposing the continuous surface) on every first keystroke — the per-tab filter
        // below is all that's needed there.
        if (q.isNotBlank() && previous.isBlank() && singleMode) {
            val wasForced = presenter.forceShowAllCategories
            presenter.forceShowAllCategories = if (isTabbedMode) {
                preferences.librarySearchAcrossTabs().get()
            } else {
                preferences.showAllCategoriesWhenSearchingSingleCategory().get()
            }
            if (presenter.forceShowAllCategories != wasForced) presenter.updateLibrary()
        } else if (q.isBlank() && previous.isNotBlank() && singleMode) {
            if (!isSubClass && !isTabbedMode) {
                preferences.showAllCategoriesWhenSearchingSingleCategory()
                    .set(presenter.forceShowAllCategories)
            }
            val wasForced = presenter.forceShowAllCategories
            presenter.forceShowAllCategories = false
            if (wasForced) presenter.updateLibrary()
        }

        // Set the filter on every live adapter BEFORE any code path that can launch a
        // filter coroutine (applyTabbedSearchVisibility → setItems → adapter.launchFilter).
        // In tabbed mode without flatten the visible adapters are the per-tab page adapters
        // (pagerAdapter), not mAdapter — only writing to mAdapter would leave the visible
        // tabs unfiltered and make search appear to do nothing.
        forEachLibraryAdapter { a, _ -> a.setFilter(q) }
        if (q.isNotBlank()) {
            searchItem.string = q
            if (adapter.scrollableHeaders.isEmpty() && !isSubClass) {
                adapter.addScrollableHeader(searchItem)
            }
        } else if (adapter.scrollableHeaders.isNotEmpty()) {
            adapter.removeAllScrollableHeaders()
        }
        // In tabbed mode the visible surface is the pager pages, not mAdapter — give each page its
        // own "Search globally" header so the affordance is reachable while searching tabs too.
        if (isTabbedMode) pagerAdapter?.refreshSearchGloballyHeaders(q)
        showAllCategoriesView?.isGone =
            isTabbedMode || preferences.showAllCategories().get() || presenter.groupType != BY_DEFAULT || q.isBlank()
        showAllCategoriesView?.isSelected = presenter.forceShowAllCategories

        if (q != previous && q.isNotBlank()) {
            binding.libraryGridRecycler.recycler.scrollToPosition(0)
        }

        // Defer the view-tree switch to the next frame so onQueryTextChange returns first
        // and any in-flight FlexibleAdapter layout settles before applyTabbedViewTree's
        // setItems(emptyList()) fires. Without this, a fast clear-and-collapse on back
        // could land an updateDataSet mid-layout → RecyclerView "Inconsistency detected".
        if (isTabbedMode) view?.post { applyTabbedSearchVisibility() }

        if (presenter.currentLibraryItems.isNotEmpty()) {
            forEachLibraryAdapter { a, _ -> a.requestFilter() }
        }
        return true
    }

    override fun onDestroyActionMode(mode: ActionMode?) {
        selectedMangas.clear()
        selectedBooks.clear()
        actionMode = null
        lastClickPosition = -1
        forEachLibraryAdapter { ad, _ ->
            val changedPositions = (ad.selectedPositions + ad.getHeaderPositions()).distinct()
            ad.mode = SelectableAdapter.Mode.SINGLE
            ad.clearSelection()
            changedPositions.forEach(ad::notifyItemChanged)
            ad.isLongPressDragEnabled = canDrag()
        }
    }

    private fun setSelection(manga: Manga, selected: Boolean) {
        val activeAdapter = currentLibraryAdapter ?: return
        val previousMode = activeAdapter.mode
        val changed = if (selected) selectedMangas.add(manga) else selectedMangas.remove(manga)
        if (!changed) return

        if (!selected) lastClickPosition = -1
        val targetMode = if (!hasSelection) {
            SelectableAdapter.Mode.SINGLE
        } else {
            SelectableAdapter.Mode.MULTI
        }
        forEachLibraryAdapter { ad, recycler ->
            if (ad.mode != targetMode) ad.mode = targetMode
            ad.allIndexOf(manga).forEach { position ->
                if (selected) ad.addSelection(position) else ad.removeSelection(position)
                (recycler.findViewHolderForAdapterPosition(position) as? LibraryHolder)?.toggleActivation()
            }
        }
        if (selected) {
            launchUI {
                delay(100)
                forEachLibraryAdapter { ad, _ -> ad.isLongPressDragEnabled = false }
            }
        } else if (!hasSelection) {
            forEachLibraryAdapter { ad, _ -> ad.isLongPressDragEnabled = canDrag() }
        }
        updateHeaders(previousMode != activeAdapter.mode)
    }

    private fun setSelection(book: LocalBook, selected: Boolean) {
        val activeAdapter = currentLibraryAdapter ?: return
        val previousMode = activeAdapter.mode
        val changed = if (selected) {
            selectedBooks.removeAll { it.bookId == book.bookId }
            selectedBooks.add(book)
        } else {
            selectedBooks.removeAll { it.bookId == book.bookId }
        }
        if (!changed) return

        if (!selected) lastClickPosition = -1
        val targetMode = if (!hasSelection) {
            SelectableAdapter.Mode.SINGLE
        } else {
            SelectableAdapter.Mode.MULTI
        }
        forEachLibraryAdapter { ad, recycler ->
            if (ad.mode != targetMode) ad.mode = targetMode
            ad.allIndexOf(book).forEach { position ->
                if (selected) ad.addSelection(position) else ad.removeSelection(position)
                (recycler.findViewHolderForAdapterPosition(position) as? LibraryHolder)?.toggleActivation()
            }
        }
        if (selected) {
            launchUI {
                delay(100)
                forEachLibraryAdapter { ad, _ -> ad.isLongPressDragEnabled = false }
            }
        } else if (!hasSelection) {
            forEachLibraryAdapter { ad, _ -> ad.isLongPressDragEnabled = canDrag() }
        }
        updateHeaders(previousMode != activeAdapter.mode)
    }

    private fun updateHeaders(changedMode: Boolean = false) {
        val activeAdapter = currentLibraryAdapter ?: adapter
        val activeRecycler = currentLibraryRecycler
        val headerPositions = activeAdapter.getHeaderPositions()
        headerPositions.forEach {
            if (changedMode) {
                activeAdapter.notifyItemChanged(it)
            } else {
                (activeRecycler.findViewHolderForAdapterPosition(it) as? LibraryHeaderHolder)?.setSelection()
            }
        }
    }

    override fun startReading(position: Int, view: View?) {
        val activeAdapter = currentLibraryAdapter ?: return
        if (activeAdapter.mode == SelectableAdapter.Mode.MULTI) {
            toggleSelection(position)
            return
        }
        (activeAdapter.getItem(position) as? LibraryBookItem)?.let {
            openOrDownloadBook(it.book)
            return
        }
        val manga = (activeAdapter.getItem(position) as? LibraryMangaItem)?.manga?.manga ?: return
        val activity = activity ?: return
        viewScope.launch {
            val chapter = presenter.getFirstUnread(manga) ?: return@launch
            activity.apply {
                if (view != null) {
                    val (intent, bundle) = ReaderActivity
                        .newIntentWithTransitionOptions(activity, manga, chapter, view)
                    startActivity(intent, bundle)
                } else {
                    startActivity(ReaderActivity.newIntent(activity, manga, chapter))
                }
            }
        }
        destroyActionModeIfNeeded()
    }

    private fun toggleSelection(position: Int) {
        val activeAdapter = currentLibraryAdapter ?: return
        when (val item = activeAdapter.getItem(position)) {
            is LibraryMangaItem -> setSelection(item.manga.manga, !activeAdapter.isSelected(position))
            is LibraryBookItem -> setSelection(item.book, !activeAdapter.isSelected(position))
            else -> return
        }
        invalidateActionMode()
    }

    override fun canDrag(): Boolean {
        if (booksMode) return false
        val filterOff = !hasActiveFilters && presenter.groupType == BY_DEFAULT
        if (isTabbedMode) return false
        return filterOff && (currentLibraryAdapter?.mode ?: SelectableAdapter.Mode.SINGLE) != SelectableAdapter.Mode.MULTI
    }

    /**
     * Called when a manga is clicked.
     *
     * @param position the position of the element clicked.
     * @return true if the item should be selected, false otherwise.
     */
    override fun onItemClick(view: View?, position: Int): Boolean {
        val activeAdapter = currentLibraryAdapter ?: return false
        val rawItem = activeAdapter.getItem(position)
        if (activeAdapter.mode == SelectableAdapter.Mode.MULTI && (rawItem is LibraryMangaItem || rawItem is LibraryBookItem)) {
            snack?.dismiss()
            lastClickPosition = position
            toggleSelection(position)
            return false
        }
        if (rawItem is LibraryBookItem) {
            router.pushController(LocalBookDetailsController(rawItem.book.bookId).withFadeTransaction())
            return false
        }
        val item = rawItem as? LibraryMangaItem ?: return false
        openManga(item.manga.manga, view?.findViewById(R.id.card))
        return false
    }

    private fun saveStaggeredState() {
        if (binding.libraryGridRecycler.recycler.manager is StaggeredGridLayoutManager) {
            staggeredBundle = binding.libraryGridRecycler.recycler.manager.onSaveInstanceState()
        }
    }

    private fun openManga(manga: Manga, cover: View? = null) {
        val controller = MangaDetailsController(manga)
        // Grid covers get the signature cover-expand push; reduced motion and list rows keep the fade.
        if (cover == null || ReducedMotion.isEnabled()) {
            router.pushController(controller.withFadeTransaction())
            return
        }
        router.pushController(
            RouterTransaction.with(controller)
                .pushChangeHandler(
                    CoverExpandChangeHandler(
                        cover,
                        target = { controller.coverTransitionTarget() },
                        hideTarget = controller::hideCoverForTransition,
                    ),
                )
                .popChangeHandler(
                    CoverReturnChangeHandler(
                        headerCover = controller::coverTransitionSource,
                        gridCard = { gridCardFor(manga.id) },
                    ),
                ),
        )
    }

    /** The on-screen grid card currently showing [mangaId], where the cover lands on the way back. */
    private fun gridCardFor(mangaId: Long?): View? {
        if (mangaId == null || !isBindingInitialized || booksMode) return null
        val recycler = currentLibraryRecycler
        val adapter = currentLibraryAdapter ?: return null
        for (i in 0 until recycler.childCount) {
            val holder = recycler.getChildViewHolder(recycler.getChildAt(i)) as? LibraryGridHolder ?: continue
            val item = adapter.getItem(holder.flexibleAdapterPosition) as? LibraryMangaItem ?: continue
            if (item.manga.manga.id == mangaId) return holder.itemView.findViewById(R.id.card)
        }
        return null
    }

    private fun openOrDownloadBook(book: LocalBook) {
        val context = activity ?: return
        if (book.isAvailable) {
            startActivity(LocalBookReaderActivity.intent(context, book.bookId))
            return
        }

        unifiedBooksView?.showStatus(context.getString(MR.strings.local_books_downloading, book.displayName))
        viewScope.launch {
            runCatching {
                withContext(kotlinx.coroutines.Dispatchers.IO) {
                    bookAssetCoordinator.ensurePublicationAvailable(book.bookId)
                }
            }.onSuccess {
                unifiedBooksView?.showStatus(context.getString(MR.strings.local_books_downloaded, book.displayName))
                startActivity(LocalBookReaderActivity.intent(context, book.bookId))
            }.onFailure { error ->
                Logger.w(error) { "Book file unavailable: ${book.bookId}" }
                unifiedBooksView?.showStatus(context.getString(MR.strings.local_books_download_failed))
                AlertDialog.Builder(context)
                    .setTitle(context.getString(MR.strings.local_books_unavailable_title))
                    .setMessage(context.getString(MR.strings.local_books_unavailable_message))
                    .setNegativeButton(android.R.string.cancel, null)
                    .setPositiveButton(context.getString(MR.strings.local_books_relink_file)) { _, _ -> launchBooksRelink(book) }
                    .show()
            }
        }
    }

    /**
     * Called when a manga is long clicked.
     *
     * @param position the position of the element clicked.
     */
    override fun onItemLongClick(position: Int) {
        val activeAdapter = currentLibraryAdapter ?: return
        val item = activeAdapter.getItem(position)
        if (item !is LibraryMangaItem && item !is LibraryBookItem) return
        snack?.dismiss()
        if (libraryLayout == LibraryItem.LAYOUT_COVER_ONLY_GRID && actionMode == null) {
            val title = (item as? LibraryMangaItem)?.manga?.manga?.title
                ?: (item as? LibraryBookItem)?.book?.displayName.orEmpty()
            snack = view?.snack(title) {
                anchorView = activityBinding?.bottomNav
                view.elevation = 15f.dpToPx
            }
        }
        createActionModeIfNeeded()
        when {
            lastClickPosition == -1 -> setSelection(position)
            lastClickPosition > position -> for (i in position until lastClickPosition) setSelection(
                i,
            )
            lastClickPosition < position -> for (i in lastClickPosition + 1..position) setSelection(
                i,
            )
            else -> setSelection(position)
        }
        lastClickPosition = position
    }

    override fun globalSearch(query: String) {
        // Each library only lists its own family, so its global search should match it.
        val type = if (booksMode) BrowseSourceType.Novel else BrowseSourceType.Manga
        router.pushController(GlobalSearchController(query, browseType = type).withFadeTransaction())
    }

    override fun onActionStateChanged(viewHolder: RecyclerView.ViewHolder?, actionState: Int) {
        val position = viewHolder?.bindingAdapterPosition ?: return
        binding.swipeRefresh.isEnabled = actionState != ItemTouchHelper.ACTION_STATE_DRAG
        if (actionState == ItemTouchHelper.ACTION_STATE_DRAG) {
            if (lastItemPosition != null &&
                position != lastItemPosition &&
                lastItem == adapter.getItem(position)
            ) {
                // because for whatever reason you can repeatedly tap on a currently dragging manga
                adapter.removeSelection(position)
                (binding.libraryGridRecycler.recycler.findViewHolderForAdapterPosition(position) as? LibraryHolder)?.toggleActivation()
                adapter.moveItem(position, lastItemPosition!!)
            } else {
                isDragging = true
                lastItem = adapter.getItem(position)
                lastItemPosition = position
                onItemLongClick(position)
            }
        }
    }

    private fun onUpdateManga(mangaId: Long?) {
        if (mangaId == LibraryUpdateJob.STARTING_UPDATE_SOURCE) return
        if (mangaId == null) {
            adapter.getHeaderPositions().forEach { adapter.notifyItemChanged(it) }
        } else {
            presenter.updateLibrary()
        }
    }

    private fun setSelection(position: Int, selected: Boolean = true) {
        val activeAdapter = currentLibraryAdapter ?: return
        when (val item = activeAdapter.getItem(position)) {
            is LibraryMangaItem -> setSelection(item.manga.manga, selected)
            is LibraryBookItem -> setSelection(item.book, selected)
            else -> return
        }
        invalidateActionMode()
    }

    override fun onItemMove(fromPosition: Int, toPosition: Int) {
        // Because padding a recycler causes it to scroll up we have to scroll it back down... wild
        val fromItem = adapter.getItem(fromPosition)
        val toItem = adapter.getItem(toPosition)
        if (binding.libraryGridRecycler.recycler.layoutManager !is StaggeredGridLayoutManager && (
            (fromItem is LibraryItem && toItem is LibraryItem) || fromItem == null
            )
        ) {
            binding.libraryGridRecycler.recycler.scrollBy(
                0,
                binding.libraryGridRecycler.recycler.paddingTop,
            )
        }
        if (lastItemPosition == toPosition) {
            lastItemPosition = null
        } else if (lastItemPosition == null) lastItemPosition = fromPosition
    }

    override fun shouldMoveItem(fromPosition: Int, toPosition: Int): Boolean {
        if (adapter.isSelected(fromPosition)) toggleSelection(fromPosition)
        val item = adapter.getItem(fromPosition) as? LibraryMangaItem ?: return false
        val newHeader = adapter.getSectionHeader(toPosition) as? LibraryHeaderItem
        if (toPosition < 1) return false
        return (adapter.getItem(toPosition) !is LibraryHeaderItem) && (
            newHeader?.category?.id == item.manga.category || !presenter.mangaIsInCategory(
                item.manga,
                newHeader?.category?.id,
            )
            )
    }

    override fun onItemReleased(position: Int) {
        lastItem = null
        isDragging = false
        binding.swipeRefresh.isEnabled = true
        if (mAdapter == null || adapter.selectedItemCount > 0) {
            lastItemPosition = null
            return
        }
        destroyActionModeIfNeeded()
        // if nothing moved
        if (lastItemPosition == null) return
        val item = adapter.getItem(position) as? LibraryMangaItem ?: return
        val newHeader = adapter.getSectionHeader(position) as? LibraryHeaderItem
        val libraryItems = getSectionItems(adapter.getSectionHeader(position), item)
            .filterIsInstance<LibraryMangaItem>()
        val mangaIds = libraryItems.mapNotNull { it.manga.manga.id }
        if (newHeader?.category?.id == item.manga.category) {
            presenter.rearrangeCategory(item.manga.category, mangaIds)
        } else {
            if (presenter.mangaIsInCategory(item.manga, newHeader?.category?.id)) {
                adapter.moveItem(position, lastItemPosition!!)
                snack = view?.snack(MR.strings.already_in_category) {
                    anchorView = anchorView()
                    view.elevation = 15f.dpToPx
                }
                return
            }
            if (newHeader?.category != null) {
                moveMangaToCategory(
                    item.manga,
                    newHeader.category,
                    mangaIds,
                )
            }
        }
        lastItemPosition = null
    }

    private fun getSectionItems(header: IHeader<*>, skipItem: ISectionable<*, *>): List<ISectionable<*, *>> {
        val sectionItems: MutableList<ISectionable<*, *>> = ArrayList()
        var startPosition: Int = adapter.getGlobalPositionOf(header)
        var item = adapter.getItem(++startPosition) as? LibraryItem
        while (item?.header == header || item == skipItem) {
            sectionItems.add(item as ISectionable<*, *>)
            item = adapter.getItem(++startPosition) as? LibraryItem
        }
        return sectionItems
    }

    private fun moveMangaToCategory(
        manga: LibraryManga,
        category: Category?,
        mangaIds: List<Long>,
    ) {
        if (category?.id == null) return
        val oldCatId = manga.category
        presenter.moveMangaToCategory(manga, category.id, mangaIds)
        snack?.dismiss()
        snack = view?.snack(
            view!!.context!!.getString(MR.strings.moved_to_, category.name),
        ) {
            anchorView = anchorView()
            view.elevation = 15f.dpToPx
            setAction(MR.strings.undo) {
                manga.category = category.id!!
                presenter.moveMangaToCategory(manga, oldCatId, mangaIds)
            }
        }
    }

    override fun updateCategory(position: Int): Boolean {
        val itemAdapter = currentLibraryAdapter ?: adapter
        val category = (itemAdapter.getItem(position) as? LibraryHeaderItem)?.category ?: return false
        val booksNovels = if (booksMode && unifiedBooksView?.isBooksHeader(category.id) == true) {
            unifiedBooksView?.novelsFor(category.id).orEmpty().ifEmpty {
                // EPUB/PDF are local files: there is nothing remote to update.
                unifiedBooksView?.refresh()
                return false
            }
        } else {
            null
        }
        val inQueue = LibraryUpdateJob.categoryInQueue(category.id)
        snack?.dismiss()
        snack = view?.snack(
            view!!.context!!.getString(
                when {
                    inQueue -> MR.strings._already_in_queue
                    LibraryUpdateJob.isRunning(view!!.context) -> MR.strings.adding_category_to_queue
                    else -> MR.strings.updating_
                },
                if (category.id == UnifiedLibraryBooksView.BOOKS_CATEGORY_ID) {
                    view!!.context.getString(MR.strings.library_books_and_novels)
                } else {
                    category.name
                },
            ),
            Snackbar.LENGTH_LONG,
        ) {
            anchorView = anchorView()
            view.elevation = 15f.dpToPx
            setAction(MR.strings.cancel) {
                LibraryUpdateJob.stop(context)
                viewScope.launchUI {
                    NotificationReceiver.dismissNotification(
                        context,
                        Notifications.ID_LIBRARY_PROGRESS,
                    )
                }
            }
        }
        if (!inQueue) {
            LibraryUpdateJob.startNow(
                view!!.context,
                category,
                mangaToUse = when {
                    booksNovels != null -> booksNovels
                    category.isDynamic -> presenter.getMangaInCategories(category.id)
                    else -> null
                },
            )
        }
        return true
    }

    override fun toggleCategoryVisibility(position: Int) {
        if (booksMode) {
            // Only named category groups collapse; a single section behaves like a lone Comics category.
            val catId = (currentLibraryAdapter?.getItem(position) as? LibraryHeaderItem)?.category?.id ?: return
            unifiedBooksView?.toggleGroup(catId)
            binding.filterBottomSheet.filterBottomSheet.setExpandText(canCollapseOrExpandCategory())
            return
        }
        if (!presenter.showAllCategories) {
            showCategories(true)
            return
        }
        val catId = (currentLibraryAdapter ?: adapter).getItem(position)
            .let { it as? LibraryHeaderItem }
            ?.category
            ?.id ?: return
        presenter.toggleCategoryVisibility(catId)
    }

    /**
     * Nullable Boolean to tell is all is collapsed/expanded/applicable
     * true = all categories are expanded
     * false = all or some categories are collapsed
     * null = is in single category mode
     */
    fun canCollapseOrExpandCategory(): Boolean? {
        if (booksMode) {
            // Null while Books & novels is a single section, like a single-category Comics library.
            return unifiedBooksView?.allGroupsExpanded()
        }
        if (singleCategory || !presenter.showAllCategories || isSubClass) {
            return null
        }
        return presenter.allCategoriesExpanded()
    }

    private fun toggleAllCategoryVisibility() {
        if (booksMode) {
            val expanded = unifiedBooksView?.allGroupsExpanded() ?: return
            unifiedBooksView?.setAllGroupsCollapsed(expanded)
            binding.filterBottomSheet.filterBottomSheet.setExpandText(canCollapseOrExpandCategory())
        } else {
            presenter.toggleAllCategoryVisibility()
        }
    }

    /** Rebuilds the Books & novels rows after a display setting they share with Comics changes. */
    fun refreshBooksLibrary() {
        unifiedBooksView?.refresh()
    }

    /** Header counts for Books & novels, where collapsed groups hold a single placeholder row. */
    fun booksItemCount(catId: Int): Int? =
        if (booksMode) unifiedBooksView?.itemCount(catId) ?: 0 else null

    /** Only groups with novels have remote chapters to update. */
    fun booksHeaderCanUpdate(catId: Int?): Boolean =
        booksMode && unifiedBooksView?.novelsFor(catId)?.isNotEmpty() == true

    override fun manageCategory(position: Int) {
        if (booksMode) {
            // Books & novels folders are separate from Comics folders and are edited in place.
            val books = unifiedBooksView ?: return
            val header = books.libraryAdapter.getItem(position) as? LibraryHeaderItem ?: return
            val category = books.realCategory(header.category.id) ?: return
            ManageCategoryDialog(category, CategoryLibrary.BOOKS) {
                books.reloadCategories()
            }.showDialog(router)
            return
        }
        val category = (adapter.getItem(position) as? LibraryHeaderItem)?.category ?: return
        if (!category.isDynamic) {
            ManageCategoryDialog(category) {
                presenter.updateLibrary()
            }.showDialog(router)
        }
    }

    override fun sortCategory(catId: Int, sortBy: Char) {
        if (booksMode && unifiedBooksView?.isBooksHeader(catId) == true) {
            unifiedBooksView?.sortCategory(sortBy)
            return
        }
        if (LibrarySort.valueOf(sortBy) == LibrarySort.Random) {
            get<LibraryPreferences>().randomSortSeed().set(Random.nextInt())
        }
        val category = presenter.categories.find { it.id == catId }
        if (category?.isDynamic == false && sortBy == LibrarySort.DragAndDrop.categoryValue) {
            val item = adapter.findCategoryHeader(catId) ?: return
            val libraryItems = adapter.getSectionItems(item)
                .filterIsInstance<LibraryMangaItem>()
            val mangaIds = libraryItems.mapNotNull { it.manga.manga.id }
            presenter.rearrangeCategory(catId, mangaIds)
        } else {
            presenter.sortCategory(catId, sortBy)
        }
    }

    override fun selectAll(position: Int) {
        val activeAdapter = currentLibraryAdapter ?: adapter
        val header = activeAdapter.getSectionHeader(position) ?: return
        val items = activeAdapter.getSectionItemPositions(header)
        val allSelected = allSelected(position)
        for (i in items) setSelection(i, !allSelected)
    }

    override fun allSelected(position: Int): Boolean {
        val activeAdapter = currentLibraryAdapter ?: adapter
        val header = activeAdapter.getSectionHeader(position) ?: return false
        val items = activeAdapter.getSectionItemPositions(header)
        return items.all { activeAdapter.isSelected(it) }
    }

    //region sheet methods
    override fun showSheet() {
        closeTip()
        val sheetBehavior = binding.filterBottomSheet.filterBottomSheet.sheetBehavior
        when {
            sheetBehavior.isHidden() -> sheetBehavior?.collapse()
            !sheetBehavior.isExpanded() -> sheetBehavior?.expand()
            else -> showDisplayOptions()
        }
    }

    override fun hideSheet() {
        val sheetBehavior = binding.filterBottomSheet.filterBottomSheet.sheetBehavior
        when {
            sheetBehavior.isExpanded() -> sheetBehavior?.collapse()
            !sheetBehavior.isHidden() -> binding.filterBottomSheet.filterBottomSheet.sheetBehavior?.hide()
        }
    }

    override fun toggleSheet() {
        closeTip()
        when {
            binding.filterBottomSheet.filterBottomSheet.sheetBehavior.isHidden() -> binding.filterBottomSheet.filterBottomSheet.sheetBehavior?.collapse()
            !binding.filterBottomSheet.filterBottomSheet.sheetBehavior.isExpanded() -> binding.filterBottomSheet.filterBottomSheet.sheetBehavior?.expand()
            else -> binding.filterBottomSheet.filterBottomSheet.sheetBehavior?.hide()
        }
    }

    private fun launchBooksImport() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/epub+zip", "application/pdf"))
        }
        startActivityForResult(intent, booksImportRequest)
    }

    private fun launchBooksRelink(book: LocalBook) {
        booksRelinkId = book.bookId
        val type = if (book.contentType == epigraph.contract.ContentType.EPUB) {
            "application/epub+zip"
        } else {
            "application/pdf"
        }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            this.type = type
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf(type))
        }
        startActivityForResult(intent, booksRelinkRequest)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != booksImportRequest && requestCode != booksRelinkRequest) {
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        if (resultCode != Activity.RESULT_OK) return
        val uri = data?.data ?: return
        val strings = activity ?: return
        val name = queryBookDisplayName(uri).ifBlank { strings.getString(MR.strings.local_books_fallback_name) }
        val relinkId = booksRelinkId.also { booksRelinkId = null }
        viewScope.launch {
            if (requestCode == booksRelinkRequest && relinkId != null) {
                val target = withContext(kotlinx.coroutines.Dispatchers.IO) {
                    localBookRepository.find(relinkId)
                } ?: return@launch
                runCatching {
                    withContext(kotlinx.coroutines.Dispatchers.IO) {
                        localBookImportService.relink(uri, target, name)
                    }
                }.onSuccess {
                    unifiedBooksView?.showStatus(strings.getString(MR.strings.local_books_relinked, it.displayName))
                }.onFailure {
                    Logger.w(it) { "Book relink failed: $relinkId" }
                    unifiedBooksView?.showStatus(
                        strings.getString(
                            if (it is IllegalArgumentException) MR.strings.local_books_choose_original
                            else MR.strings.local_books_relink_failed,
                        ),
                    )
                }
                return@launch
            }

            runCatching {
                withContext(kotlinx.coroutines.Dispatchers.IO) {
                    localBookImportService.inspect(uri, name)
                }
            }.onSuccess { preview ->
                val context = activity ?: return@onSuccess
                val message = buildString {
                    append(preview.title?.takeIf { it.isNotBlank() } ?: preview.displayName)
                    preview.author?.takeIf { it.isNotBlank() }?.let { append("\n").append(it) }
                    append("\n\n${preview.contentType.name} • ")
                    append(android.text.format.Formatter.formatShortFileSize(context, preview.byteSize))
                    if (preview.alreadyImported) {
                        append("\n\n").append(context.getString(MR.strings.local_books_duplicate_note))
                    }
                }
                AlertDialog.Builder(context)
                    .setTitle(context.getString(MR.strings.library_import_book))
                    .setMessage(message)
                    .setNegativeButton(android.R.string.cancel, null)
                    .setPositiveButton(context.getString(MR.strings.local_books_import)) { _, _ ->
                        viewScope.launch {
                            runCatching {
                                withContext(kotlinx.coroutines.Dispatchers.IO) {
                                    localBookImportService.import(uri, name)
                                        .also { localBookImportService.fileInDefaultCategory(it) }
                                }
                            }.onSuccess {
                                unifiedBooksView?.showStatus(context.getString(MR.strings.local_books_imported, it.displayName))
                            }.onFailure {
                                Logger.w(it) { "Book import failed" }
                                unifiedBooksView?.showStatus(it.message ?: context.getString(MR.strings.local_books_import_failed))
                            }
                        }
                    }
                    .show()
            }.onFailure {
                unifiedBooksView?.showStatus(it.message ?: strings.getString(MR.strings.local_books_import_failed))
            }
        }
    }

    private fun queryBookDisplayName(uri: Uri): String = runCatching {
        activity?.contentResolver?.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME),
            null,
            null,
            null,
        )?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(cursor.getColumnIndexOrThrow(OpenableColumns.DISPLAY_NAME)) else null
        }
    }.getOrNull().orEmpty()

    private fun showBookActions(book: epigraph.books.local.LocalBook) {
        val context = activity ?: return
        val open = context.getString(MR.strings.open)
        val setCategories = context.getString(MR.strings.move_to_categories)
        val relink = context.getString(MR.strings.local_books_relink_file)
        val actions = buildList {
            if (book.isAvailable) add(open)
            add(setCategories)
            add(relink)
            add(context.getString(MR.strings.remove_from_library))
        }
        AlertDialog.Builder(context)
            .setTitle(book.displayName)
            .setItems(actions.toTypedArray()) { _, which ->
                when (actions[which]) {
                    open -> startActivity(LocalBookReaderActivity.intent(context, book.bookId))
                    setCategories -> showBookCategories(book)
                    relink -> launchBooksRelink(book)
                    else -> removeBook(book)
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun showBookCategories(book: epigraph.books.local.LocalBook) {
        val context = activity ?: return
        val books = unifiedBooksView ?: return
        val categories = books.assignableCategories
        val createCategory = {
            // Books & novels folders are their own list; a new one is created right here.
            ManageCategoryDialog(null, CategoryLibrary.BOOKS) { newId ->
                viewScope.launch {
                    newId?.let {
                        withContext(kotlinx.coroutines.Dispatchers.IO) {
                            localBookRepository.setCategory(book.bookId, it.toLong(), true)
                        }
                    }
                    books.reloadCategories()
                }
            }.show(context)
        }
        if (categories.isEmpty()) {
            createCategory()
            return
        }
        val current = books.categoryIdsOf(book.bookId).toSet()
        val checked = BooleanArray(categories.size) { categories[it].id in current }
        AlertDialog.Builder(context)
            .setTitle(MR.strings.move_to_categories)
            .setMultiChoiceItems(categories.map { it.name }.toTypedArray(), checked) { _, which, isChecked ->
                checked[which] = isChecked
            }
            .setNegativeButton(android.R.string.cancel, null)
            .setNeutralButton(context.getString(MR.strings.new_category)) { _, _ -> createCategory() }
            .setPositiveButton(android.R.string.ok) { _, _ ->
                viewScope.launch {
                    runCatching {
                        withContext(kotlinx.coroutines.Dispatchers.IO) {
                            categories.forEachIndexed { index, category ->
                                val id = category.id ?: return@forEachIndexed
                                if (checked[index] != (id in current)) {
                                    localBookRepository.setCategory(book.bookId, id.toLong(), checked[index])
                                }
                            }
                        }
                    }.onFailure { books.showStatus(context.getString(MR.strings.local_books_categories_failed)) }
                    books.reloadCategories()
                }
            }
            .show()
    }

    private fun removeBook(book: epigraph.books.local.LocalBook) {
        viewScope.launch {
            runCatching { localBookRepository.remove(book.bookId, removeFile = true) }
                .onFailure { activity?.let { unifiedBooksView?.showStatus(it.getString(MR.strings.local_books_remove_failed)) } }
        }
    }

    /**
     * The Books group at the top of the list. Right after the adapter swap nothing is laid out
     * yet, and the list opens at its first group.
     */
    private fun booksHeaderName(): String =
        (getHeader() ?: currentLibraryAdapter?.currentItems?.firstOrNull { it is LibraryHeaderItem } as? LibraryHeaderItem)
            ?.category?.name?.takeIf { it.isNotBlank() }
            ?: booksCategoryName()

    private fun booksCategoryName(): String = unifiedBooksView?.category?.name
        ?: view?.context?.getString(MR.strings.default_value)
        ?: "Default"

    private fun updateBooksEmptyState() {
        if (!booksMode || !isBindingInitialized) return
        // FlexibleAdapter may retain/insert synthetic headers/placeholders when the category has
        // no visible works. Chrome is not content: only actual works suppress the empty state.
        val hasVisibleRows = unifiedBooksView?.libraryAdapter?.currentItems?.any { item ->
            item is LibraryMangaItem || item is LibraryBookItem ||
                // A collapsed group still holds works; only a filtered-empty one is blank.
                (item is LibraryPlaceholderItem && item.type is LibraryPlaceholderItem.Type.Hidden)
        } == true
        val collectionHasContent = unifiedBooksView?.isCollectionEmpty == false
        val hasBooksContent = collectionHasContent && hasVisibleRows
        // The category hopper belongs to the Comics presenter; Books headers are few and inline.
        binding.categoryHopperFrame.isVisible = false
        binding.jumperCategoryText.isVisible = false
        // Before the first snapshot lands the collection is unknown, not empty.
        // A search shows the global-search header instead, as Comics does; the empty view would
        // cover that header and swallow its taps.
        if (hasBooksContent || unifiedBooksView?.hasLoadedCollection != true || query.isNotBlank()) {
            binding.emptyView.hide()
            return
        }

        val filtered = hasActiveFilters
        binding.emptyView.show(
            Icons.Filled.HeartBroken,
            if (filtered) MR.strings.no_matches_for_filters else MR.strings.library_books_empty,
            if (!filtered) {
                listOf(
                    EmptyView.Action(MR.strings.library_import_book) { launchBooksImport() },
                )
            } else {
                emptyList()
            },
        )
        binding.emptyView.alpha = 1f
        binding.emptyView.requestLayout()
    }

    private fun scheduleBooksEmptyStateUpdate() {
        if (!isBindingInitialized) return
        binding.emptyView.post {
            if (!booksMode || !isBindingInitialized) return@post
            // BaseController can refresh the local toolbar after the dataset switch, and the groups
            // may have changed; name the group now at the top, as Comics does.
            setActiveCategory()
            updateBooksEmptyState()
        }
    }

    private fun setBooksMode(enabled: Boolean, force: Boolean = false) {
        if (booksMode == enabled && !force) return
        destroyActionModeIfNeeded()
        booksMode = enabled
        args.putBoolean(ARG_BOOKS_MODE, enabled)

        // Books is a dataset switch, not a second layout. Keep the same RecyclerView and all of
        // the Comics chrome alive; only the adapter and the type-filter scope change.
        if (enabled) {
            binding.recyclerLayout.isVisible = true
            binding.recyclerLayout.alpha = 1f
            binding.progress.isVisible = false
            binding.emptyView.hide()
            binding.recyclerCover.isVisible = false
            binding.recyclerCover.isClickable = false
            binding.recyclerCover.isFocusable = false
            if (binding.libraryGridRecycler.recycler.adapter === adapter) {
                comicsScrollState = binding.libraryGridRecycler.recycler.manager.onSaveInstanceState()
            }
            binding.libraryGridRecycler.recycler.adapter = unifiedBooksView?.libraryAdapter
        } else {
            binding.recyclerCover.isVisible = true
            binding.libraryGridRecycler.recycler.adapter = adapter
            // Applied on the next layout, so Comics reopens on the category it was showing.
            comicsScrollState?.let { binding.libraryGridRecycler.recycler.manager.onRestoreInstanceState(it) }
            comicsScrollState = null
        }
        syncFastScrollerAdapter()
        setRecyclerLayout()
        binding.libraryGridRecycler.recycler.isVisible = enabled || !isTabbedMode
        binding.libraryPager.isVisible = !enabled && isTabbedMode
        binding.recyclerShadow.isVisible = true
        binding.categoryRecycler.isVisible = false
        // The category is still represented by the normal section header below the search card.
        // Do not surface a second category pill in the app bar: Books must share Comics' chrome.
        binding.headerCard.isVisible = showCategoryInTitle
        binding.fastScroller.isVisible = true
        binding.categoryHopperFrame.isVisible =
            !enabled && !singleCategory && !preferences.hideHopper().get() && !isTabbedMode
        binding.jumperCategoryText.isVisible = !enabled && !preferences.hideHopper().get()
        binding.filterBottomSheet.filterBottomSheet.setBooksMode(enabled)
        binding.filterBottomSheet.root.isVisible = true
        appBar()?.setTitle(getTitle(), true)
        appBar()?.mainToolbar?.menu?.findItem(R.id.action_search)?.isVisible = false
        appBar()?.mainToolbar?.menu?.findItem(R.id.action_filter)?.isVisible = true
        updateBooksToggleItem()
        if (enabled) {
            appBar()?.clearTabs()
            appBar()?.y = 0f
            unifiedBooksView?.setTypeFilter(booksTypeFilter)
            binding.filterBottomSheet.filterBottomSheet.restoreBooksTypeFilter(booksTypeFilter)
            unifiedBooksView?.refresh()
            // The search bar keeps its text across the switch; apply it to Books as well.
            search(query)
            setActiveCategory()
            updateBooksEmptyState()
            scheduleBooksEmptyStateUpdate()
            refreshDisplayChrome()
            updateHopperY()
        } else {
            // Scrolling Books moved the active header onto its groups; Comics resumes its own.
            activeCategory = lastUsedCategory
            // The header title still holds the Books group name; the mini bar below copies it
            // into the search subtitle, so set the Comics category first.
            setActiveCategory()
            // The search bar may have changed while Books was showing; filter Comics by it too.
            search(query)
            reconcileDisplaySurface()
            refreshDisplayChrome()
            presenter.updateLibrary()
        }
    }

    override val keepsCompactSearchBar: Boolean
        get() = isBindingInitialized && binding.recyclerCover.isClickable

    override fun canStillGoBack(): Boolean {
        if (booksMode) return true
        return isBindingInitialized && (
            binding.recyclerCover.isClickable ||
                binding.filterBottomSheet.filterBottomSheet.sheetBehavior.isExpanded()
            )
    }

    override fun handleBack(): Boolean {
        if (booksMode) {
            setBooksMode(false)
            return true
        }
        if (binding.recyclerCover.isClickable) {
            showCategories(false)
            return true
        }
        if (binding.filterBottomSheet.filterBottomSheet.sheetBehavior.isExpanded()) {
            binding.filterBottomSheet.filterBottomSheet.sheetBehavior?.collapse()
            return true
        }
        return false
    }

    private companion object {
        const val ARG_BOOKS_MODE = "aethon_library_books_mode"
        const val STATE_QUERY = "epigraph_library_query"
    }
    //endregion

    //region Toolbar options methods
    override fun onActionViewExpand(item: MenuItem?) {
        if (!booksMode && !isTabbedMode && !binding.recyclerCover.isClickable && query.isBlank() &&
            !singleCategory && presenter.showAllCategories
        ) {
            showCategories(true)
        }
    }

    override fun onActionViewCollapse(item: MenuItem?) {
        if (binding.recyclerCover.isClickable) {
            showCategories(false)
        }
    }

    override fun onSearchActionViewLongClickQuery(): String? {
        if (preferences.showLibrarySearchSuggestions().get()) {
            val suggestion = preferences.librarySearchSuggestion().get().takeIf { it.isNotBlank() }
            return suggestion?.removeSuffix("…")
        }
        return null
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        when (item.itemId) {
            R.id.action_search -> expandActionViewFromInteraction = true
            R.id.action_filter -> {
                hasExpanded = true
                val sheetBehavior = binding.filterBottomSheet.filterBottomSheet.sheetBehavior
                if (!sheetBehavior.isExpanded() && !sheetBehavior.isSettling()) {
                    sheetBehavior?.expand()
                } else {
                    showDisplayOptions()
                }
            }
            R.id.action_books -> {
                setBooksMode(!booksMode)
            }
            R.id.action_more -> {
                val activity = activity as? MainActivity
                    ?: return super.onOptionsItemSelected(item)
                activity.showOverflowDialog(
                    showUpdateLibrary = true,
                    onUpdateLibrary = {
                        if (!LibraryUpdateJob.isRunning(activity)) {
                            updateLibrary()
                            destroyActionModeIfNeeded()
                        }
                    },
                    // Books mode keeps the same three toolbar actions as Comics; the import entry
                    // lives in the shared overflow so the toolbar never spills into a native menu.
                    onImportBooks = if (booksMode) ({ launchBooksImport() }) else null,
                )
            }
            else -> return super.onOptionsItemSelected(item)
        }
        return true
    }
    //endregion

    //region Action Mode Methods
    /**
     * Creates the action mode if it's not created already.
     */
    private fun createActionModeIfNeeded() {
        if (actionMode == null) {
            actionMode = (activity as AppCompatActivity).startSupportActionMode(this)
            val view = activity?.window?.currentFocus ?: return
            val imm =
                activity?.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    ?: return
            imm.hideSoftInputFromWindow(view.windowToken, 0)
        }
    }

    fun showCategoriesController() {
        val library = if (booksMode) CategoryLibrary.BOOKS else CategoryLibrary.COMICS
        router.pushController(CategoryController(library).withFadeTransaction())
        displaySheet?.dismiss()
    }

    /**
     * Destroys the action mode.
     */
    private fun destroyActionModeIfNeeded() {
        actionMode?.finish()
    }

    /**
     * Invalidates the action mode, forcing it to refresh its content.
     */
    private fun invalidateActionMode() {
        actionMode?.invalidate()
    }

    override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
        mode.menuInflater.inflate(R.menu.library_selection, menu)
        return true
    }

    override fun onPrepareActionMode(mode: ActionMode, menu: Menu): Boolean {
        val count = totalSelectionCount
        val hasRemoteManga = selectedMangas.any { it.source != LocalSource.ID }
        val migrationItem = menu.findItem(R.id.action_migrate)
        val shareItem = menu.findItem(R.id.action_share)
        val categoryItem = menu.findItem(R.id.action_move_to_category)
        val downloadUnreadItem = menu.findItem(R.id.action_download_unread)
        val relinkItem = menu.findItem(R.id.action_relink_file)
        categoryItem.isVisible = if (booksMode) true else presenter.isCategoryMoreThanOne()
        migrationItem.isVisible = hasRemoteManga
        downloadUnreadItem?.isVisible = hasRemoteManga
        relinkItem?.isVisible = selectedBooks.size == 1 && selectedMangas.isEmpty()
        shareItem.isVisible = count > 0
        if (count == 0) {
            destroyActionModeIfNeeded()
        } else {
            mode.title = view?.context?.getString(MR.strings.selected_, count)
        }
        return false
    }
    //endregion

    override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean {
        when (item.itemId) {
            R.id.action_move_to_category -> {
                if (selectedBooks.isNotEmpty()) {
                    showBooksCategories(selectedBooks.toList(), selectedMangas.toList())
                } else {
                    showChangeMangaCategoriesSheet()
                }
            }
            R.id.action_relink_file -> {
                val target = selectedBooks.singleOrNull() ?: return true
                destroyActionModeIfNeeded()
                launchBooksRelink(target)
            }
            R.id.action_share -> shareManga()
            R.id.action_delete -> {
                if (selectedMangas.isEmpty() && selectedBooks.isNotEmpty()) {
                    val booksToRemove = selectedBooks.toList()
                    activity!!.materialAlertDialog()
                        .setTitle(MR.strings.remove_from_library)
                        .setMessage(
                            if (booksToRemove.size == 1) {
                                activity!!.getString(MR.strings.local_books_remove_message, booksToRemove.first().displayName)
                            } else {
                                activity!!.getString(MR.strings.remove_from_library)
                            },
                        )
                        .setPositiveButton(MR.strings.remove) { _, _ ->
                            removeSelectedBooks(booksToRemove)
                        }
                        .setNegativeButton(AR.string.cancel, null)
                        .show()
                    return true
                }
                val options = arrayOf(
                    MR.strings.remove_downloads,
                    MR.strings.remove_from_library,
                )
                    .map { activity!!.getString(it) }
                activity!!.materialAlertDialog()
                    .setTitle(MR.strings.remove)
                    .setMultiChoiceItems(
                        options.toTypedArray(),
                        options.map { true }.toBooleanArray(),
                    ) { dialog, position, _ ->
                        if (position == 0) {
                            val listView = (dialog as AlertDialog).listView
                            listView.setItemChecked(position, true)
                        }
                    }
                    .setPositiveButton(MR.strings.remove) { dialog, _ ->
                        val listView = (dialog as AlertDialog).listView
                        val booksToRemove = selectedBooks.toList()
                        if (listView.isItemChecked(1)) {
                            deleteMangasFromLibrary()
                            if (booksToRemove.isNotEmpty()) removeSelectedBooks(booksToRemove)
                        } else {
                            val mangas = selectedMangas.toList()
                            presenter.confirmDeletion(mangas, false)
                        }
                    }
                    .setNegativeButton(AR.string.cancel, null)
                    .show().apply {
                        disableItems(arrayOf(options.first()))
                    }
            }
            R.id.action_download_unread -> {
                presenter.downloadUnread(selectedMangas.toList())
            }
            R.id.action_mark_as_read -> {
                activity!!.materialAlertDialog()
                    .setMessage(MR.strings.mark_all_chapters_as_read)
                    .setPositiveButton(MR.strings.mark_as_read) { _, _ ->
                        markSelectionReadStatus(MR.strings.marked_as_read, true)
                    }
                    .setNegativeButton(AR.string.cancel, null)
                    .show()
            }
            R.id.action_mark_as_unread -> {
                activity!!.materialAlertDialog()
                    .setMessage(MR.strings.mark_all_chapters_as_unread)
                    .setPositiveButton(MR.strings.mark_as_unread) { _, _ ->
                        markSelectionReadStatus(MR.strings.marked_as_unread, false)
                    }
                    .setNegativeButton(AR.string.cancel, null)
                    .show()
            }
            R.id.action_migrate -> {
                val skipPre = preferences.skipPreMigration().get()
                PreMigrationController.navigateToMigration(
                    skipPre,
                    router,
                    selectedMangas.filter { !it.isLocal() }.mapNotNull { it.id },
                )
                destroyActionModeIfNeeded()
            }
            R.id.action_select_all -> selectAllInActiveCategory()
            else -> return false
        }
        return true
    }

    private fun selectAllInActiveCategory() {
        if (booksMode) {
            val pageAdapter = currentLibraryAdapter ?: return
            val positions = (0 until pageAdapter.itemCount).filter {
                val item = pageAdapter.getItem(it)
                item is LibraryMangaItem || item is LibraryBookItem
            }
            if (positions.isEmpty()) return
            val allAlready = positions.all { pageAdapter.isSelected(it) }
            positions.forEach { setSelection(it, !allAlready) }
            invalidateActionMode()
            return
        }
        if (isTabbedMode) {
            val pageAdapter = currentLibraryAdapter ?: return
            val mangas = (0 until pageAdapter.itemCount).mapNotNull {
                (pageAdapter.getItem(it) as? LibraryMangaItem)?.manga?.manga
            }
            if (mangas.isEmpty()) return
            val allAlready = mangas.all { it in selectedMangas }
            mangas.forEach { setSelection(it, !allAlready) }
            invalidateActionMode()
        } else {
            val headerPos = mAdapter?.indexOf(activeCategory) ?: -1
            if (headerPos >= 0) selectAll(headerPos)
        }
    }

    private fun showBooksCategories(targetBooks: List<LocalBook>, targetNovels: List<Manga>) = viewScope.launch {
        val context = activity ?: return@launch
        val books = unifiedBooksView ?: return@launch
        val categories = books.assignableCategories
        val getCategories: yokai.domain.category.interactor.GetCategories = get()
        val setMangaCategories: yokai.domain.category.interactor.SetMangaCategories = get()
        suspend fun applyChanges(changes: Map<Long, Boolean>) = withContext(Dispatchers.IO) {
            targetBooks.forEach { book ->
                changes.forEach { (id, enabled) -> localBookRepository.setCategory(book.bookId, id, enabled) }
            }
            targetNovels.forEach { novel ->
                val mangaId = novel.id ?: return@forEach
                val current = getCategories.awaitByMangaId(mangaId).mapNotNull { it.id?.toLong() }.toMutableSet()
                changes.forEach { (id, enabled) -> if (enabled) current.add(id) else current.remove(id) }
                setMangaCategories.await(mangaId, current.toList())
            }
        }
        val createCategory = {
            ManageCategoryDialog(null, CategoryLibrary.BOOKS) { newId ->
                viewScope.launch {
                    if (newId != null) {
                        applyChanges(mapOf(newId.toLong() to true))
                        books.reloadCategories()
                        destroyActionModeIfNeeded()
                    }
                }
            }.show(context)
        }
        if (categories.isEmpty()) {
            createCategory()
            return@launch
        }
        val currentByBook = targetBooks.associate { it.bookId to books.categoryIdsOf(it.bookId).toSet() }
        val currentNovelCategories = withContext(Dispatchers.IO) {
            targetNovels.map { novel ->
                novel.id?.let { getCategories.awaitByMangaId(it) }.orEmpty().mapNotNull { it.id?.toLong() }.toSet()
            }
        }
        if (!isAttached) return@launch
        val checked = BooleanArray(categories.size) { index ->
            val catId = categories[index].id
            catId != null && targetBooks.all { catId in currentByBook[it.bookId].orEmpty() } &&
                currentNovelCategories.all { catId.toLong() in it }
        }
        val changes = mutableMapOf<Long, Boolean>()
        AlertDialog.Builder(context)
            .setTitle(MR.strings.move_to_categories)
            .setMultiChoiceItems(categories.map { it.name }.toTypedArray(), checked) { _, which, isChecked ->
                categories[which].id?.let { changes[it.toLong()] = isChecked }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .setNeutralButton(context.getString(MR.strings.new_category)) { _, _ -> createCategory() }
            .setPositiveButton(android.R.string.ok) { _, _ ->
                viewScope.launch {
                    runCatching {
                        if (changes.isNotEmpty()) applyChanges(changes)
                    }.onFailure { books.showStatus(context.getString(MR.strings.local_books_categories_failed)) }
                    books.reloadCategories()
                    destroyActionModeIfNeeded()
                }
            }
            .show()
    }

    private fun removeSelectedBooks(booksToRemove: List<LocalBook>) {
        if (booksToRemove.isEmpty()) return
        destroyActionModeIfNeeded()
        viewScope.launch {
            runCatching {
                withContext(kotlinx.coroutines.Dispatchers.IO) {
                    booksToRemove.forEach { book ->
                        localBookRepository.remove(book.bookId, removeFile = true)
                    }
                }
            }.onFailure { activity?.let { unifiedBooksView?.showStatus(it.getString(MR.strings.local_books_remove_failed)) } }
        }
    }

    private fun markSelectionReadStatus(resource: StringResource, markRead: Boolean) {
        val booksToMark = selectedBooks.toList()
        if (booksToMark.isNotEmpty()) {
            viewScope.launch {
                withContext(kotlinx.coroutines.Dispatchers.IO) {
                    booksToMark.forEach { book ->
                        val helper = epigraph.books.reader.BookChapterProgress(book, null)
                        localBookRepository.resetChaptersRead(book.bookId, if (markRead) helper.chapterCount else 0)
                        localBookRepository.saveProgress(
                            book.bookId,
                            if (markRead) helper.end() else helper.startOf(0),
                            reset = !markRead,
                        )
                    }
                }
                unifiedBooksView?.reload()
            }
        }
        if (selectedMangas.isNotEmpty()) {
            markReadStatus(resource, markRead)
        } else {
            destroyActionModeIfNeeded()
            snack?.dismiss()
            snack = view?.snack(resource, Snackbar.LENGTH_SHORT) {
                anchorView = anchorView()
                view.elevation = 15f.dpToPx
            }
        }
    }

    private fun markReadStatus(resource: StringResource, markRead: Boolean) {
        val mapMangaChapters = presenter.markReadStatus(selectedMangas.toList(), markRead)
        destroyActionModeIfNeeded()
        snack?.dismiss()
        snack = view?.snack(resource, Snackbar.LENGTH_INDEFINITE) {
            anchorView = anchorView()
            view.elevation = 15f.dpToPx
            var undoing = false
            setAction(MR.strings.undo) {
                presenter.undoMarkReadStatus(mapMangaChapters)
                undoing = true
            }
            addCallback(
                object : BaseTransientBottomBar.BaseCallback<Snackbar>() {
                    override fun onDismissed(
                        transientBottomBar: Snackbar?,
                        event: Int,
                    ) {
                        super.onDismissed(transientBottomBar, event)
                        if (!undoing) {
                            presenter.confirmMarkReadStatus(
                                mapMangaChapters,
                                markRead,
                            )
                        }
                    }
                },
            )
        }
        (activity as? MainActivity)?.setUndoSnackBar(snack)
    }

    @Volatile
    private var preparingShare = false

    /**
     * Shares the selected works as the Epigraph share card (their covers and names) together with
     * a markdown list of their titles linked to their pages, ready to post in Discord or any chat.
     */
    private fun shareManga() {
        val context = view?.context ?: return
        val mangas = selectedMangas.toList()
        val books = selectedBooks.toList()
        val totalWorks = mangas.size + books.size
        if (totalWorks == 0 || preparingShare) return
        preparingShare = true
        viewScope.launchIO {
            try {
                val workUrls = mangas.associate { it.id to presenter.getMangaUrl(it) }
                val baseText = LibraryShareText.buildText(
                    mangas.map { LibraryShareWork(it.title, workUrls[it.id]) } +
                        books.map { LibraryShareWork(it.displayName, null) },
                )
                val extensionManager: eu.kanade.tachiyomi.extension.ExtensionManager = yokai.util.koin.get()
                val sourceManager: eu.kanade.tachiyomi.source.SourceManager = yokai.util.koin.get()
                val installedExtBySourceId = buildMap {
                    extensionManager.installedExtensionsFlow.value.forEach { ext ->
                        ext.sources.forEach { src -> putIfAbsent(src.id, ext) }
                    }
                }
                val manifest = epigraph.library.LibraryShareLink.buildManifest(
                    mangas.map { manga ->
                        val ext = installedExtBySourceId[manga.source]
                        val src = sourceManager.get(manga.source)
                        epigraph.library.LibraryShareLink.WorkInput(
                            title = manga.title,
                            sourceId = manga.source,
                            url = manga.url,
                            sourceName = src?.name ?: ext?.name,
                            sourceLang = src?.lang ?: ext?.lang,
                            pkgName = ext?.pkgName,
                            repoUrl = ext?.repoUrl,
                            webUrl = workUrls[manga.id],
                            coverUrl = manga.thumbnail_url,
                            kind = if (booksMode || src is epigraph.novel.source.NovelSource) "book" else "comic",
                        )
                    } + books.map { book ->
                        epigraph.library.LibraryShareLink.WorkInput(
                            title = book.displayName,
                            sourceId = null,
                            url = null,
                            kind = "book",
                        )
                    },
                )
                val inlineToken = if (manifest.works.isNotEmpty()) {
                    epigraph.library.LibraryShareLink.encodeManifest(manifest)
                } else {
                    null
                }

                var pngBytes: ByteArray? = null
                val image = runCatching {
                    // Only the works the card shows need a cover; the last cell counts the rest.
                    val coverCount = LibraryShareText.collageLayout(totalWorks).covers
                    val mangaCoverTarget = mangas.take(coverCount)
                    val remainingCoverSlots = (coverCount - mangaCoverTarget.size).coerceAtLeast(0)
                    val bookCoverTarget = books.take(remainingCoverSlots)
                    val mangaCovers = LibraryShareCard.loadCovers(context, mangaCoverTarget)
                    val bookImporter: LocalBookPrivateImporter = get()
                    val bookCovers = LibraryShareCard.loadBookCovers(context, bookCoverTarget) { book ->
                        bookImporter.materializeCover(java.io.File(book.privatePath), book.contentType, book.sha256)
                    }
                    val allCovers = mangaCovers + bookCovers
                    val allTitles = mangas.map { it.title } + books.map { it.displayName }
                    val card = LibraryShareCard.render(
                        context,
                        allTitles.mapIndexed { index, title -> LibraryShareCardWork(title, allCovers.getOrNull(index)) },
                        context.getString(MR.plurals.library_share_card_count, totalWorks, totalWorks),
                    ) { count -> context.getString(MR.plurals.library_share_more, count, count) }
                    try {
                        val bytes = LibraryShareCard.encodePngBytes(card, inlineToken)
                        pngBytes = bytes
                        LibraryShareCard.writePngBytes(context, bytes).getUriCompat(context)
                    } finally {
                        card.recycle()
                    }
                }.onFailure { Logger.e(it) { "Unable to create the library share card" } }.getOrNull()

                val capturedPngBytes = pngBytes
                val hostedImageUrl = if (
                    inlineToken != null &&
                    capturedPngBytes != null
                ) {
                    epigraph.library.LibraryShareLink.uploadCardPng(capturedPngBytes)
                } else {
                    null
                }
                val importToken = epigraph.library.LibraryShareLink.chooseShareLinkToken(inlineToken, hostedImageUrl)
                val buttons = importToken?.let { token ->
                    val viewLabel = context.getString(MR.strings.library_share_view_list)
                    val viewUrl = epigraph.library.LibraryShareLink.buildShareWebUrl(token, hostedImageUrl, viewOnly = true)
                    val viewButton = "[$viewLabel](<$viewUrl>)"
                    val canImport = manifest.works.any { it.sourceId != null && it.url.isNotEmpty() }
                    if (canImport) {
                        val addLabel = context.getString(MR.strings.library_share_open_in_epigraph)
                        val addUrl = epigraph.library.LibraryShareLink.buildShareWebUrl(token, hostedImageUrl)
                        val both = "[$addLabel](<$addUrl>) · $viewButton"
                        both.takeIf { it.length <= 1_900 } ?: viewButton
                    } else {
                        viewButton
                    }.takeIf { it.length <= 1_900 }
                }
                val text = if (hostedImageUrl != null) {
                    listOfNotNull(buttons, "[Previews]($hostedImageUrl)").joinToString("\n\n")
                } else {
                    buttons ?: baseText
                }
                withContext(Dispatchers.Main) {
                    if (!isAttached) return@withContext
                    if (image == null && hostedImageUrl == null) {
                        context.toast(MR.strings.library_share_image_failed)
                    }
                    // Discord uses the hosted preview. Keep the local PNG for a share without an upload.
                    sendShare(context, text, image.takeIf { hostedImageUrl == null })
                }
            } finally {
                preparingShare = false
            }
        }
    }

    private fun sendShare(context: Context, text: String, image: Uri?) {
        if (!isAttached || (image == null && text.isEmpty())) return
        val intent = Intent(Intent.ACTION_SEND).apply {
            if (text.isNotEmpty()) putExtra(Intent.EXTRA_TEXT, text)
            if (image != null) {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, image)
                clipData = ClipData.newRawUri(null, image)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } else {
                type = "text/plain"
            }
        }
        startActivity(Intent.createChooser(intent, context.getString(MR.strings.share)))
    }

    open fun deleteMangasFromLibrary() {
        val mangas = selectedMangas.toList()
        presenter.removeMangaFromLibrary(mangas)
        destroyActionModeIfNeeded()
        snack?.dismiss()
        snack = view?.snack(
            activity?.getString(MR.strings.removed_from_library) ?: "",
            Snackbar.LENGTH_INDEFINITE,
        ) {
            anchorView = anchorView()
            view.elevation = 15f.dpToPx
            var undoing = false
            setAction(MR.strings.undo) {
                presenter.reAddMangas(mangas)
                undoing = true
            }
            addCallback(
                object : BaseTransientBottomBar.BaseCallback<Snackbar>() {
                    override fun onDismissed(transientBottomBar: Snackbar?, event: Int) {
                        super.onDismissed(transientBottomBar, event)
                        if (!undoing) presenter.confirmDeletion(mangas)
                    }
                },
            )
        }
        (activity as? MainActivity)?.setUndoSnackBar(snack)
    }

    /**
     * Move the selected manga to a list of categories.
     */
    private fun showChangeMangaCategoriesSheet() {
        val activity = activity ?: return
        viewScope.launchIO {
            selectedMangas.toList().moveCategories(activity) {
                presenter.updateLibrary()
                destroyActionModeIfNeeded()
            }
        }
    }

}
