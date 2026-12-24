export type BookSubtype = "epub" | "pdf";

export interface BookTocItem {
  id: string;
  label: string;
  href: string;
  depth: number;
}

export interface BookSpineItem {
  id: string;
  href: string;
  label: string;
}

export interface BookSectionSummaryItem {
  id: string;
  label: string;
  href: string;
  depth: number;
}

export interface BookEntry {
  id: string;
  assetFingerprint?: string;
  mimeType?: string;
  byteSize?: number | null;
  title: string;
  author: string | null;
  description: string | null;
  genres?: string[];
  /** Normalized ISBN-10/ISBN-13 values extracted from local book metadata. */
  isbns?: string[];
  metadataBackfillVersion?: number;
  coverPath: string | null;
  /** Legacy migration-only field. Never use as an active render source. */
  coverUrl?: string | null;
  /** Optional explicit Hardcover link for imported PDFs/EPUBs. */
  hardcoverBookId?: number | null;
  /** Public Hardcover/OpenLibrary cover cached at link time. */
  hardcoverCoverUrl?: string | null;
  subtype: BookSubtype;
  pageCount?: number | null;
  createdAt: number;
  updatedAt: number;
  importPath: string;
  assetPath: string;
  /** Legacy backfill-only fields. New canonical books persist summary/counts instead. */
  toc?: BookTocItem[];
  spine?: BookSpineItem[];
  tocCount?: number;
  spineCount?: number;
  sectionsSummary?: BookSectionSummaryItem[];
  sectionCount?: number;
  /** Synced cover the desktop backend owns; carried through so writes do not drop it. */
  hasCover?: boolean;
  coverAssetSha256?: string;
  coverAssetByteSize?: number;
  coverAssetMimeType?: string;
}

export interface BookProgress {
  bookId: string;
  location: string | null;
  href: string | null;
  progressPercent: number;
  lastReadAt: number;
  pageIndex?: number | null;
  totalPages?: number | null;
  sectionLabel?: string | null;
  /** How far into the current EPUB section the page starts, 0..1; the phone opens there. */
  sectionProgression?: number | null;
  renderer?: BookSubtype | null;
  /** When the book was last marked unread; sync only lets a position go back with it. */
  resetAt?: number;
}

export interface BookBookmarkEntry {
  bookId: string;
  bookmarkId?: string;
  location: string | null;
  href: string | null;
  pageIndex: number | null;
  progressPercent: number;
  label?: string;
  note?: string;
  createdAtMs?: number;
  updatedAtMs?: number;
  savedAt: number;
}

export interface ParsedBookCover {
  bytesBase64: string;
  ext: string;
  mediaType: string;
}

export interface ParsedEpubBook {
  title: string;
  author: string | null;
  description: string | null;
  genres: string[];
  isbns: string[];
  toc: BookTocItem[];
  spine: BookSpineItem[];
  cover: ParsedBookCover | null;
}
