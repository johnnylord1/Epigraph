// ── Library ──────────────────────────────────────────────────────────────────

export {
  GET_LIBRARY,
  GET_CHAPTERS,
  RESTORE_BACKUP,
  GET_RESTORE_STATUS,
  GET_CATEGORIES_SUMMARY,
  GET_DOWNLOAD_STATUS,
  UPDATE_EXTENSION,
  GET_TRACKERS,
  GET_LIBRARY_TRACKING_SUMMARY,
} from "./startupQueries";

export const GET_LIBRARY_CHAPTER_COUNTS = `
  query GetLibraryChapterCounts {
    mangas(condition: { inLibrary: true }) {
      nodes {
        id
        chapters {
          totalCount
        }
      }
    }
  }
`;

export const GET_LIBRARY_SEARCH_SNAPSHOT = `
  query GetLibrarySearchSnapshot {
    mangas(condition: { inLibrary: true }) {
      nodes {
        id
        title
        author
        thumbnailUrl
        thumbnailUrlLastFetched
        realUrl
        inLibrary
        downloadCount
        unreadCount
        inLibraryAt
        chaptersLastFetchedAt
        latestFetchedChapter {
          fetchedAt
        }
        latestUploadedChapter {
          uploadDate
        }
        lastReadChapter {
          lastReadAt
        }
        status
        genre
        sourceId
        source {
          id
          name
          lang
          displayName
        }
      }
    }
  }
`;

export const GET_ALL_MANGA = `
  query GetAllManga {
    mangas {
      nodes {
        id
        title
        author
        thumbnailUrl
        thumbnailUrlLastFetched
        inLibrary
        downloadCount
        source {
          id
          name
          lang
          displayName
        }
      }
    }
  }
`;

export const GET_MANGA = `
  query GetManga($id: Int!) {
    manga(id: $id) {
      id
      title
      description
      thumbnailUrl
      thumbnailUrlLastFetched
      status
      author
      artist
      genre
      inLibrary
      realUrl
      source {
        id
        name
        lang
        displayName
      }
    }
  }
`;

/** What names a work on every device: its source and its address there. */
export const GET_MANGA_ADDRESS = `
  query GetMangaAddress($id: Int!) {
    manga(id: $id) { sourceId url }
  }
`;

export const FETCH_CHAPTERS = `
  mutation FetchChapters($mangaId: Int!) {
    fetchChapters(input: { mangaId: $mangaId }) {
      chapters {
        id
        name
        chapterNumber
        sourceOrder
        isRead
        isDownloaded
        isBookmarked
        pageCount
        mangaId
        uploadDate
        realUrl
        lastPageRead
        scanlator
      }
    }
  }
`;

export const FETCH_CHAPTER_PAGES = `
  mutation FetchChapterPages($chapterId: Int!) {
    fetchChapterPages(input: { chapterId: $chapterId }) {
      pages
    }
  }
`;

export const UPDATE_LIBRARY = `
  mutation UpdateLibrary($categories: [Int!]) {
    updateLibrary(input: { categories: $categories }) {
      updateStatus {
        jobsInfo {
          isRunning
          finishedJobs
          totalJobs
          skippedCategoriesCount
          skippedMangasCount
        }
      }
    }
  }
`;

export const GET_LIBRARY_UPDATE_STATUS = `
  query LibraryUpdateStatus {
    libraryUpdateStatus {
      jobsInfo {
        isRunning
        finishedJobs
        totalJobs
        skippedCategoriesCount
        skippedMangasCount
      }
    }
  }
`;

export const UPDATE_STOP = `
  mutation UpdateStop {
    updateStop(input: {}) {
      clientMutationId
    }
  }
`;

export const UPDATE_MANGA = `
  mutation UpdateManga($id: Int!, $inLibrary: Boolean) {
    updateManga(input: { id: $id, patch: { inLibrary: $inLibrary } }) {
      manga {
        id
        inLibrary
      }
    }
  }
`;

export const MARK_CHAPTERS_READ = `
  mutation MarkChaptersRead($ids: [Int!]!, $isRead: Boolean!) {
    updateChapters(input: { ids: $ids, patch: { isRead: $isRead } }) {
      chapters {
        id
        isRead
      }
    }
  }
`;

export const UPDATE_CHAPTERS_PROGRESS = `
  mutation UpdateChaptersProgress($ids: [Int!]!, $isRead: Boolean, $isBookmarked: Boolean, $lastPageRead: Int) {
    updateChapters(input: { ids: $ids, patch: { isRead: $isRead, isBookmarked: $isBookmarked, lastPageRead: $lastPageRead } }) {
      chapters {
        id
        isRead
        isBookmarked
        lastPageRead
      }
    }
  }
`;

export const DELETE_DOWNLOADED_CHAPTERS = `
  mutation DeleteDownloadedChapters($ids: [Int!]!) {
    deleteDownloadedChapters(input: { ids: $ids }) {
      chapters {
        id
        isDownloaded
      }
    }
  }
`;

export const GET_DOWNLOADED_CHAPTERS_PAGES = `
  query GetDownloadedChaptersPages {
    chapters(condition: { isDownloaded: true }) {
      nodes {
        pageCount
      }
    }
  }
`;

export const GET_DOWNLOADS_PATH = `
  query GetDownloadsPath {
    settings {
      downloadsPath
      localSourcePath
    }
  }
`;

export const SET_DOWNLOADS_PATH = `
  mutation SetDownloadsPath($path: String!) {
    setSettings(input: { settings: { downloadsPath: $path } }) {
      settings { downloadsPath }
    }
  }
`;

export const SET_LOCAL_SOURCE_PATH = `
  mutation SetLocalSourcePath($path: String!) {
    setSettings(input: { settings: { localSourcePath: $path } }) {
      settings { localSourcePath }
    }
  }
`;

export const CREATE_BACKUP = `
  mutation CreateBackup($includeCategories: Boolean, $includeChapters: Boolean) {
    createBackup(input: { includeCategories: $includeCategories, includeChapters: $includeChapters }) {
      url
    }
  }
`;

export const VALIDATE_BACKUP = `
  query ValidateBackup($backup: Upload!) {
    validateBackup(input: { backup: $backup }) {
      missingSources {
        id
        name
      }
      missingTrackers {
        name
      }
    }
  }
`;

// ── Categories ────────────────────────────────────────────────────────────────

export const GET_CATEGORIES_WITH_MANGA_IDS = `
  query GetCategoriesWithMangaIds {
    categories {
      nodes {
        id
        name
        order
        default
        includeInUpdate
        includeInDownload
        mangas {
          nodes {
            id
            inLibrary
          }
        }
      }
    }
  }
`;

export const CREATE_CATEGORY = `
  mutation CreateCategory($name: String!) {
    createCategory(input: { name: $name }) {
      category {
        id
        name
        order
        default
        includeInUpdate
        includeInDownload
      }
    }
  }
`;

export const UPDATE_CATEGORY = `
  mutation UpdateCategory($id: Int!, $name: String) {
    updateCategory(input: { id: $id, patch: { name: $name } }) {
      category {
        id
        name
        order
      }
    }
  }
`;

export const UPDATE_CATEGORY_UPDATE_RULE = `
  mutation UpdateCategoryUpdateRule($id: Int!, $includeInUpdate: IncludeOrExclude!) {
    updateCategory(input: { id: $id, patch: { includeInUpdate: $includeInUpdate } }) {
      category {
        id
        name
        order
        default
        includeInUpdate
        includeInDownload
      }
    }
  }
`;

export const SET_LIBRARY_UPDATE_RULES = `
  mutation SetLibraryUpdateRules(
    $excludeCompleted: Boolean!
    $excludeEntryWithUnreadChapters: Boolean!
    $excludeNotStarted: Boolean!
    $excludeUnreadChapters: Boolean!
  ) {
    setSettings(input: {
      settings: {
        excludeCompleted: $excludeCompleted
        excludeEntryWithUnreadChapters: $excludeEntryWithUnreadChapters
        excludeNotStarted: $excludeNotStarted
        excludeUnreadChapters: $excludeUnreadChapters
      }
    }) {
      settings {
        excludeCompleted
        excludeEntryWithUnreadChapters
        excludeNotStarted
        excludeUnreadChapters
      }
    }
  }
`;

export const DELETE_CATEGORY = `
  mutation DeleteCategory($id: Int!) {
    deleteCategory(input: { categoryId: $id }) {
      category {
        id
      }
    }
  }
`;

export const UPDATE_CATEGORY_ORDER = `
  mutation UpdateCategoryOrder($id: Int!, $position: Int!) {
    updateCategoryOrder(input: { id: $id, position: $position }) {
      categories {
        id
        name
        order
        default
        includeInUpdate
        includeInDownload
      }
    }
  }
`;

export const UPDATE_MANGA_CATEGORIES = `
  mutation UpdateMangaCategories($mangaId: Int!, $addTo: [Int!]!, $removeFrom: [Int!]!) {
    updateMangaCategories(input: { id: $mangaId, patch: { addToCategories: $addTo, removeFromCategories: $removeFrom } }) {
      manga {
        id
      }
    }
  }
`;

// ── Downloads ─────────────────────────────────────────────────────────────────

export const ENQUEUE_DOWNLOAD = `
  mutation EnqueueDownload($chapterId: Int!) {
    enqueueChapterDownload(input: { id: $chapterId }) {
      downloadStatus {
        state
        queue {
          progress
          state
          chapter {
            id
            name
            pageCount
            mangaId
            manga { id title thumbnailUrl }
          }
        }
      }
    }
  }
`;

export const ENQUEUE_CHAPTERS_DOWNLOAD = `
  mutation EnqueueChaptersDownload($chapterIds: [Int!]!) {
    enqueueChapterDownloads(input: { ids: $chapterIds }) {
      downloadStatus {
        state
      }
    }
  }
`;

export const DEQUEUE_DOWNLOAD = `
  mutation DequeueDownload($chapterId: Int!) {
    dequeueChapterDownload(input: { id: $chapterId }) {
      downloadStatus {
        state
      }
    }
  }
`;

export const START_DOWNLOADER = `
  mutation StartDownloader {
    startDownloader(input: {}) {
      downloadStatus {
        state
        queue {
          progress
          state
          chapter {
            id
            name
            pageCount
            mangaId
            manga { id title thumbnailUrl }
          }
        }
      }
    }
  }
`;

export const STOP_DOWNLOADER = `
  mutation StopDownloader {
    stopDownloader(input: {}) {
      downloadStatus {
        state
        queue {
          progress
          state
          chapter {
            id
            name
            pageCount
            mangaId
            manga { id title thumbnailUrl }
          }
        }
      }
    }
  }
`;

// ── Sources ───────────────────────────────────────────────────────────────────

export const REORDER_DOWNLOAD = `
  mutation ReorderDownload($chapterId: Int!, $to: Int!) {
    reorderChapterDownload(input: { chapterId: $chapterId, to: $to }) {
      downloadStatus {
        state
        queue {
          progress
          state
          chapter {
            id
            name
            pageCount
            mangaId
            manga { id title thumbnailUrl }
          }
        }
      }
    }
  }
`;

export const GET_SOURCES = `
  query GetSources {
    sources {
      nodes {
        id
        name
        lang
        displayName
        iconUrl
        isNsfw
      }
    }
  }
`;

export const GET_SOURCES_WITH_EXTENSIONS = `
  query GetSourcesWithExtensions {
    sources {
      nodes {
        id
        name
        lang
        displayName
        iconUrl
        isNsfw
        extension {
          pkgName
          name
          lang
        }
      }
    }
  }
`;

export const FETCH_SOURCE_MANGA = `
  mutation FetchSourceManga($source: LongString!, $type: FetchSourceMangaType!, $page: Int!, $query: String) {
    fetchSourceManga(input: { source: $source, type: $type, page: $page, query: $query }) {
      mangas {
        id
          title
          thumbnailUrl
          inLibrary
          status
          genre
          source {
            id
            name
            lang
            displayName
        }
      }
      hasNextPage
    }
  }
`;

export const FETCH_MANGA = `
  mutation FetchManga($id: Int!) {
    fetchManga(input: { id: $id }) {
      manga {
        id
        title
        description
        thumbnailUrl
        thumbnailUrlLastFetched
        status
        author
        artist
        genre
        inLibrary
        realUrl
        source {
          id
          name
          lang
          displayName
        }
      }
    }
  }
`;

// ── Extensions ────────────────────────────────────────────────────────────────

export const GET_EXTENSIONS = `
  query GetExtensions {
    extensions {
      nodes {
        apkName
        pkgName
        name
        lang
        versionName
        versionCode
        isInstalled
        isObsolete
        hasUpdate
        iconUrl
        repo
      }
    }
  }
`;

export const FETCH_EXTENSIONS = `
  mutation FetchExtensions {
    fetchExtensions(input: {}) {
      extensions {
        apkName
        pkgName
        name
        lang
        versionName
        versionCode
        isInstalled
        isObsolete
        hasUpdate
        iconUrl
        repo
      }
    }
  }
`;

export const INSTALL_EXTERNAL_EXTENSION = `
  mutation InstallExternalExtension($extensionFile: Upload!) {
    installExternalExtension(input: { extensionFile: $extensionFile }) {
      extension {
        apkName
        pkgName
        name
        lang
        versionName
        versionCode
        isInstalled
        isObsolete
        hasUpdate
        iconUrl
        repo
      }
    }
  }
`;

// ── Settings ──────────────────────────────────────────────────────────────────

export const GET_SETTINGS = `
  query GetSettings {
    settings {
      extensionRepos
    }
  }
`;

export type LegacyRepoSettings = { settings: { extensionRepos: string[] | null } };

/** The repositories a pre-v2.3 Suwayomi keeps in its settings. */
export function legacyExtensionRepos(data: LegacyRepoSettings): string[] {
  return data.settings.extensionRepos ?? [];
}

export const SET_EXTENSION_REPOS = `
  mutation SetExtensionRepos($repos: [String!]!) {
    setSettings(input: { settings: { extensionRepos: $repos } }) {
      settings {
        extensionRepos
      }
    }
  }
`;

export const GET_SERVER_SECURITY = `
  query GetServerSecurity {
    settings {
      authMode
      authUsername
      socksProxyEnabled
      socksProxyHost
      socksProxyPort
      socksProxyVersion
      socksProxyUsername
      flareSolverrEnabled
      flareSolverrUrl
      flareSolverrTimeout
      flareSolverrSessionName
      flareSolverrSessionTtl
      flareSolverrAsResponseFallback
    }
  }
`;

export const SET_SERVER_AUTH = `
  mutation SetServerAuth($authMode: AuthMode!, $authUsername: String!, $authPassword: String!) {
    setSettings(input: { settings: { authMode: $authMode, authUsername: $authUsername, authPassword: $authPassword } }) {
      settings {
        authMode
        authUsername
      }
    }
  }
`;

export const SET_SOCKS_PROXY = `
  mutation SetSocksProxy(
    $socksProxyEnabled: Boolean!
    $socksProxyHost: String!
    $socksProxyPort: String!
    $socksProxyVersion: Int!
    $socksProxyUsername: String!
    $socksProxyPassword: String!
  ) {
    setSettings(input: { settings: {
      socksProxyEnabled: $socksProxyEnabled
      socksProxyHost: $socksProxyHost
      socksProxyPort: $socksProxyPort
      socksProxyVersion: $socksProxyVersion
      socksProxyUsername: $socksProxyUsername
      socksProxyPassword: $socksProxyPassword
    }}) {
      settings {
        socksProxyEnabled
        socksProxyHost
        socksProxyPort
        socksProxyVersion
        socksProxyUsername
      }
    }
  }
`;

export const SET_FLARESOLVERR = `
  mutation SetFlareSolverr(
    $flareSolverrEnabled: Boolean!
    $flareSolverrUrl: String!
    $flareSolverrTimeout: Int!
    $flareSolverrSessionName: String!
    $flareSolverrSessionTtl: Int!
    $flareSolverrAsResponseFallback: Boolean!
  ) {
    setSettings(input: { settings: {
      flareSolverrEnabled: $flareSolverrEnabled
      flareSolverrUrl: $flareSolverrUrl
      flareSolverrTimeout: $flareSolverrTimeout
      flareSolverrSessionName: $flareSolverrSessionName
      flareSolverrSessionTtl: $flareSolverrSessionTtl
      flareSolverrAsResponseFallback: $flareSolverrAsResponseFallback
    }}) {
      settings {
        flareSolverrEnabled
        flareSolverrUrl
        flareSolverrTimeout
        flareSolverrSessionName
        flareSolverrSessionTtl
        flareSolverrAsResponseFallback
      }
    }
  }
`;

// ── Trackers ──────────────────────────────────────────────────────────────────

export const GET_MANGA_TRACK_RECORDS = `
  query GetMangaTrackRecords($mangaId: Int!) {
    manga(id: $mangaId) {
      trackRecords {
        nodes {
          id
          trackerId
          remoteId
          title
          status
          score
          displayScore
          lastChapterRead
          totalChapters
          remoteUrl
          tracker {
            id
            name
            icon
          }
          startDate
          finishDate
          private
        }
      }
    }
  }
`;

export const SEARCH_TRACKER = `
  query SearchTracker($trackerId: Int!, $query: String!) {
    searchTracker(input: { trackerId: $trackerId, query: $query }) {
      trackSearches {
        id
        trackerId
        remoteId
        title
        coverUrl
        summary
        publishingStatus
        publishingType
        startDate
        totalChapters
        trackingUrl
      }
    }
  }
`;

export const BIND_TRACK = `
  mutation BindTrack($mangaId: Int!, $trackerId: Int!, $remoteId: LongString!) {
    bindTrack(input: { mangaId: $mangaId, trackerId: $trackerId, remoteId: $remoteId }) {
      trackRecord {
        id
        trackerId
        remoteId
        title
        status
        score
        displayScore
        lastChapterRead
        totalChapters
        remoteUrl
        startDate
        finishDate
        private
      }
    }
  }
`;

export const UPDATE_TRACK = `
  mutation UpdateTrack($recordId: Int!, $status: Int, $lastChapterRead: Float, $scoreString: String, $startDate: LongString, $finishDate: LongString, $private: Boolean) {
    updateTrack(input: { recordId: $recordId, status: $status, lastChapterRead: $lastChapterRead, scoreString: $scoreString, startDate: $startDate, finishDate: $finishDate, private: $private }) {
      trackRecord {
        id
        trackerId
        status
        score
        displayScore
        lastChapterRead
        totalChapters
        startDate
        finishDate
        private
      }
    }
  }
`;

export const UNBIND_TRACK = `
  mutation UnbindTrack($recordId: Int!) {
    unbindTrack(input: { recordId: $recordId }) {
      trackRecord {
        id
      }
    }
  }
`;

export const FETCH_TRACK = `
  mutation FetchTrack($recordId: Int!) {
    fetchTrack(input: { recordId: $recordId }) {
      trackRecord {
        id
        trackerId
        status
        score
        displayScore
        lastChapterRead
        totalChapters
        startDate
        finishDate
      }
    }
  }
`;

export const GET_ALL_TRACKER_RECORDS = `
  query GetAllTrackerRecords {
    trackers {
      nodes {
          id
          name
          icon
          isLoggedIn
          authUrl
          supportsPrivateTracking
          scores
          statuses { value name }
        trackRecords {
          nodes {
            id
            trackerId
            remoteId
            title
            status
            score
            displayScore
            lastChapterRead
            totalChapters
            remoteUrl
            startDate
            finishDate
            private
            manga {
              id
              title
              thumbnailUrl
              inLibrary
              genre
              status
              source {
                id
                name
                lang
                displayName
              }
            }
          }
        }
      }
    }
  }
`;

export const GET_TRACKER_RECORDS = `
  query GetTrackerRecords($trackerId: Int!) {
    trackers(condition: { id: $trackerId }) {
      nodes {
        id
        name
        statuses { value name }
        trackRecords {
          nodes {
            id
            title
            status
            displayScore
            lastChapterRead
            totalChapters
            remoteUrl
            manga {
              id
              title
              thumbnailUrl
            }
          }
        }
      }
    }
  }
`;

export const LOGIN_TRACKER_OAUTH = `
  mutation LoginTrackerOAuth($trackerId: Int!, $callbackUrl: String!) {
    loginTrackerOAuth(input: { trackerId: $trackerId, callbackUrl: $callbackUrl }) {
      isLoggedIn
      tracker {
        id
        name
        isLoggedIn
        authUrl
      }
    }
  }
`;

export const LOGIN_TRACKER_CREDENTIALS = `
  mutation LoginTrackerCredentials($trackerId: Int!, $username: String!, $password: String!) {
    loginTrackerCredentials(input: { trackerId: $trackerId, username: $username, password: $password }) {
      isLoggedIn
      tracker {
        id
        name
        isLoggedIn
        authUrl
      }
    }
  }
`;

export const LOGOUT_TRACKER = `
  mutation LogoutTracker($trackerId: Int!) {
    logoutTracker(input: { trackerId: $trackerId }) {
      tracker {
        id
        name
        isLoggedIn
        authUrl
      }
    }
  }
`;

// Chapters read on any device (the phone's reads reach Suwayomi through Epigraph Core).
export const GET_RECENTLY_READ_CHAPTERS = `
  query GetRecentlyReadChapters($first: Int!, $after: LongString!) {
    chapters(
      filter: { lastReadAt: { greaterThan: $after } }
      orderBy: LAST_READ_AT
      orderByType: DESC
      first: $first
    ) {
      nodes { id name lastReadAt manga { id title thumbnailUrl inLibrary } }
    }
  }
`;

/** Just what telling the chapter Continue reading opens takes, for a few works at once. */
export const GET_CONTINUE_CHAPTERS = `
  query GetContinueChapters($mangaIds: [Int!]!) {
    chapters(filter: { mangaId: { in: $mangaIds } }) {
      nodes { id name mangaId sourceOrder isRead lastPageRead pageCount }
    }
  }
`;

/** Only of works in the library. Suwayomi takes twice as long to filter by that. */
export const GET_READ_LIBRARY_CHAPTERS = `
  query GetReadLibraryChapters($first: Int!) {
    chapters(
      filter: { lastReadAt: { greaterThan: "0" }, inLibrary: { equalTo: true } }
      orderBy: LAST_READ_AT
      orderByType: DESC
      first: $first
    ) {
      nodes { id name lastReadAt manga { id title thumbnailUrl inLibrary } }
    }
  }
`;
