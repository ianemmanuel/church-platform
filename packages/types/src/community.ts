/** Sermon comments, moderation and announcements. */

export interface PublicComment {
  /** A public identifier; never the database key. */
  id: string;
  /** Null when the comment was removed but still has replies. */
  body: string | null;
  author: string | null;
  createdAt: string;
  edited: boolean;
  replies: PublicComment[];
}

export interface PublicCommentListResponse {
  items: PublicComment[];
  page: number;
  pageSize: number;
  total: number;
}

/** What the signed-in member may do in one sermon's discussion. */
export interface MyCommentsResponse {
  canComment: boolean;
  displayName: string;
  comments: { id: string; editableUntil: string | null }[];
}

// ---- Moderation -------------------------------------------------------------

export type CommentStatusDto = "VISIBLE" | "HIDDEN" | "REMOVED" | "DELETED";
export type ModerationView = "reported" | "all" | "hidden";

export interface ModerationComment {
  id: string;
  body: string;
  status: CommentStatusDto;
  isReply: boolean;
  createdAt: string;
  sermon: { slug: string; title: string };
  author: { userId: string; name: string; restricted: boolean };
  openReports: number;
  reasons: string[];
}

export interface ModerationListResponse {
  items: ModerationComment[];
  page: number;
  pageSize: number;
  total: number;
}

export interface RestrictionListResponse {
  items: {
    userId: string;
    name: string;
    reason: string | null;
    createdAt: string;
  }[];
}

// ---- Announcements ----------------------------------------------------------

export type AnnouncementStatusDto = "DRAFT" | "PUBLISHED" | "ARCHIVED";

export interface PublicAnnouncement {
  slug: string;
  title: string;
  body: string;
  publishedAt: string;
}

export interface PublicAnnouncementListResponse {
  items: PublicAnnouncement[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AdminAnnouncement {
  id: string;
  slug: string;
  title: string;
  body: string;
  status: AnnouncementStatusDto;
  publishAt: string | null;
  expiresAt: string | null;
  version: number;
  /** Published, started and not expired right now. */
  isLive: boolean;
  actions: ("publish" | "archive")[];
  canEdit: boolean;
  updatedAt: string;
}

export interface AdminAnnouncementListResponse {
  items: AdminAnnouncement[];
  page: number;
  pageSize: number;
  total: number;
}
