/**
 * Content contracts: messages (sermons), their workflow, media uploads and
 * the public reading API. What the API reports and accepts. Like every
 * contract here they carry no authority: the API recomputes permissions,
 * ownership and allowed actions itself.
 */

export type MessageStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "CHANGES_REQUESTED"
  | "APPROVED"
  | "PUBLISHED"
  | "UNPUBLISHED"
  | "ARCHIVED";

/** Workflow actions. The API decides which are allowed, per message and caller. */
export type MessageAction =
  | "submit"
  | "withdraw"
  | "requestChanges"
  | "approve"
  | "publish"
  | "unpublish"
  | "archive"
  | "restore";

export interface ScriptureReferenceDto {
  /** USFM book id, e.g. "ROM". */
  book: string;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
}

export interface TopicDto {
  slug: string;
  name: string;
}

/** A cover image with a short-lived signed read URL. */
export interface CoverImageDto {
  /** Signed URL: expires, never store it. */
  url: string;
  width: number | null;
  height: number | null;
  alt: string;
}

export interface MessageAuthorDto {
  id: string;
  name: string | null;
}

// ---- Privileged (admin) -----------------------------------------------------

export interface MessageListItem {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  status: MessageStatus;
  author: MessageAuthorDto;
  updatedAt: string;
  submittedAt: string | null;
  /** When the live revision was published; null while nothing is public. */
  publishedAt: string | null;
  /** A revision is publicly readable right now. */
  isLive: boolean;
  /** The working copy differs from what is live (status is not PUBLISHED). */
  hasUnpublishedChanges: boolean;
}

export interface MessageListResponse {
  items: MessageListItem[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ReviewDto {
  id: string;
  decision: "CHANGES_REQUESTED" | "APPROVED";
  note: string | null;
  reviewer: MessageAuthorDto;
  messageVersion: number;
  createdAt: string;
}

export interface MessageDetail extends MessageListItem {
  body: string;
  readingMinutes: number;
  /** Send back when saving or acting (optimistic concurrency). */
  version: number;
  scripture: ScriptureReferenceDto[];
  topics: TopicDto[];
  coverMediaId: string | null;
  cover: CoverImageDto | null;
  coverAlt: string | null;
  approvedAt: string | null;
  liveRevisionNumber: number | null;
  reviews: ReviewDto[];
  /** What THIS caller may do now (computed by the API). */
  actions: MessageAction[];
  canEdit: boolean;
}

export interface ContentOverviewResponse {
  counts: {
    total: number;
    drafts: number;
    pendingReview: number;
    changesRequested: number;
    approved: number;
    published: number;
    archived: number;
  };
  /** Most recently changed messages the caller may see. */
  recent: MessageListItem[];
}

export interface TopicListResponse {
  topics: TopicDto[];
}

// ---- Uploads -----------------------------------------------------------------

export interface UploadIntentRequest {
  /** What the browser claims; validated, never trusted. */
  contentType: string;
  fileName: string;
  size: number;
}

/** Everything the browser needs to upload directly to storage. */
export interface UploadIntentResponse {
  uploadId: string;
  bucket: string;
  /** Server-generated object path. */
  path: string;
  /** Signed upload token, valid for this exact path only. */
  token: string;
  contentType: string;
  maxBytes: number;
  expiresAt: string;
}

export interface UploadStatusResponse {
  uploadId: string;
  status:
    "PENDING_UPLOAD" | "UPLOADED" | "ATTACHED" | "CLEANUP_PENDING" | "DELETED";
  width: number | null;
  height: number | null;
  size: number | null;
  /** Signed preview URL once the upload is verified. */
  previewUrl: string | null;
}

// ---- Public ------------------------------------------------------------------

export interface PublicMessageListItem {
  slug: string;
  title: string;
  excerpt: string;
  /** When the sermon was FIRST published (stable across corrections). */
  publishedAt: string;
  readingMinutes: number;
  authorName: string;
  cover: CoverImageDto | null;
  scripture: ScriptureReferenceDto[];
  topics: TopicDto[];
}

export interface PublicMessage extends PublicMessageListItem {
  body: string;
}

export type SermonSort = "relevance" | "newest" | "oldest";

export interface PublicMessageListResponse {
  items: PublicMessageListItem[];
  page: number;
  pageSize: number;
  total: number;
  /** The order actually applied. */
  sort: SermonSort;
  /** Set when the search text was read as a Scripture reference. */
  reference: string | null;
}

export interface PublicFacetsResponse {
  topics: (TopicDto & { count: number })[];
  books: { book: string; count: number }[];
}

// ---- Revision history (privileged, read-only) -------------------------------

/** One published snapshot of a sermon. Snapshots never change. */
export interface RevisionSummary {
  /** 1, 2, 3 ... per sermon. */
  number: number;
  title: string;
  authorName: string;
  approvedByName: string | null;
  publishedByName: string | null;
  approvedAt: string;
  publishedAt: string;
  /** This is what the public site shows right now. */
  isLive: boolean;
}

export interface RevisionListResponse {
  messageId: string;
  /** Title of the current working copy. */
  currentTitle: string;
  currentStatus: MessageStatus;
  /** Newest first. */
  items: RevisionSummary[];
}

export interface RevisionDetail extends RevisionSummary {
  messageId: string;
  currentTitle: string;
  excerpt: string;
  body: string;
  readingMinutes: number;
  scripture: ScriptureReferenceDto[];
  topics: TopicDto[];
  cover: CoverImageDto | null;
}
