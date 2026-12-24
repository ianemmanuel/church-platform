import type { PublicMessageListItem } from "./content.js";

export interface BookmarkStatus {
  bookmarked: boolean;
}

/** The member's saved sermons that are public now, newest saved first. */
export interface BookmarkListResponse {
  items: PublicMessageListItem[];
  page: number;
  pageSize: number;
  total: number;
}
