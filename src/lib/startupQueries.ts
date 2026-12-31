// Suwayomi reads every chapter of every work asked for, once for each of these.
const LIBRARY_CHAPTER_NUMBER_FIELDS = `
  unreadCount
  chapters {
    totalCount
  }
  latestFetchedChapter {
    fetchedAt
  }
  latestUploadedChapter {
    uploadDate
  }
  lastReadChapter {
    lastReadAt
  }
`;

const LIBRARY_DETAIL_FIELDS = `
  id
  title
  author
  thumbnailUrl
  thumbnailUrlLastFetched
  url
  realUrl
  initialized
  inLibrary
  inLibraryAt
  chaptersLastFetchedAt
  status
  genre
  sourceId
  source {
    id
    name
    lang
    displayName
  }
`;

const LIBRARY_WORK_FIELDS = `
  ${LIBRARY_DETAIL_FIELDS}
  downloadCount
  ${LIBRARY_CHAPTER_NUMBER_FIELDS}
`;

/** Pages read the library with readLibraryWorks(), which only asks for all of it like this when it is small. */
export const GET_LIBRARY = `
  query GetLibrary($first: Int) {
    mangas(condition: { inLibrary: true }, first: $first) {
      totalCount
      nodes {
        ${LIBRARY_WORK_FIELDS}
      }
    }
  }
`;

/** Every work without what has to be counted from its chapters. */
export const GET_LIBRARY_DETAILS = `
  query GetLibraryDetails {
    mangas(condition: { inLibrary: true }) {
      nodes {
        ${LIBRARY_DETAIL_FIELDS}
      }
    }
  }
`;

export const GET_LIBRARY_DOWNLOADED = `
  query GetLibraryDownloaded {
    chapters(condition: { isDownloaded: true }) {
      nodes {
        mangaId
        isDownloaded
      }
    }
  }
`;

/**
 * The downloaded chapters, those read or fetched since a moment, and the edited ones. One question, as Suwayomi
 * reads its whole chapter table for each. `$edited` is never empty: it would read that as no filter at all.
 */
export const GET_LIBRARY_CHANGED_CHAPTERS = `
  query GetLibraryChangedChapters($since: LongString!, $edited: [Int!]!) {
    chapters(filter: { or: [
      { isDownloaded: { equalTo: true } }
      { lastReadAt: { greaterThanOrEqualTo: $since } }
      { fetchedAt: { greaterThanOrEqualTo: $since } }
      { id: { in: $edited } }
    ] }) {
      nodes {
        id
        mangaId
        isDownloaded
        lastReadAt
        fetchedAt
      }
    }
  }
`;

export const GET_LIBRARY_CHAPTER_NUMBERS = `
  query GetLibraryChapterNumbers($ids: [Int!]!) {
    mangas(filter: { id: { in: $ids } }) {
      nodes {
        id
        url
        chaptersLastFetchedAt
        ${LIBRARY_CHAPTER_NUMBER_FIELDS}
      }
    }
  }
`;

/** How many works the library holds, without reading any of them. */
export const COUNT_LIBRARY = `
  query CountLibrary {
    mangas(condition: { inLibrary: true }, first: 1) {
      totalCount
    }
  }
`;

/** The same fields as GET_LIBRARY for only some works, in the library or not. */
export const GET_LIBRARY_WORKS = `
  query GetLibraryWorks($ids: [Int!]!) {
    mangas(filter: { id: { in: $ids } }) {
      nodes {
        ${LIBRARY_WORK_FIELDS}
      }
    }
  }
`;

export const GET_CHAPTERS = `
  query GetChapters($mangaId: Int!) {
    chapters(condition: { mangaId: $mangaId }) {
      nodes {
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

export const RESTORE_BACKUP = `
  mutation RestoreBackup($backup: Upload!) {
    restoreBackup(input: { backup: $backup }) {
      id
      status {
        mangaProgress
        state
        totalManga
      }
    }
  }
`;

export const GET_RESTORE_STATUS = `
  query RestoreStatus($id: String!) {
    restoreStatus(id: $id) {
      mangaProgress
      state
      totalManga
    }
  }
`;

export const GET_CATEGORIES_SUMMARY = `
  query GetCategoriesSummary {
    categories {
      nodes {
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

export const GET_DOWNLOAD_STATUS = `
  query GetDownloadStatus {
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
          manga {
            id
            title
            thumbnailUrl
          }
        }
      }
    }
  }
`;

export const UPDATE_EXTENSION = `
  mutation UpdateExtension($id: String!, $install: Boolean, $uninstall: Boolean, $update: Boolean) {
    updateExtension(input: { id: $id, patch: { install: $install, uninstall: $uninstall, update: $update } }) {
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

export const GET_TRACKERS = `
  query GetTrackers {
    trackers {
      nodes {
        id
        name
        icon
        isLoggedIn
        authUrl
        supportsPrivateTracking
        scores
        statuses {
          value
          name
        }
      }
    }
  }
`;

export const GET_LIBRARY_TRACKING_SUMMARY = `
  query GetLibraryTrackingSummary {
    trackers {
      nodes {
        id
        isLoggedIn
        statuses {
          value
          name
        }
        trackRecords {
          nodes {
            status
            totalChapters
            manga {
              id
              inLibrary
            }
          }
        }
      }
    }
  }
`;
