import "server-only";
import type {
  ContentOverviewResponse,
  MeResponse,
  ModerationListResponse,
} from "@repo/types";
import { loadAdmin } from "@/lib/admin-data";

export const REPORTED_COMMENTS =
  "/v1/admin/comments?view=reported&page=1&pageSize=20";

export interface AttentionItem {
  key: "review" | "changes" | "comments";
  href: string;
  count: number;
  text: string;
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * What is waiting for this person, from the API's own counts. There is no
 * read state: an item leaves when the work is done.
 */
export async function loadAttention(me: MeResponse): Promise<AttentionItem[]> {
  const held = new Set(me.permissions);
  const reviews = held.has("content.review");
  const writes = held.has("content.submit") || held.has("content.edit_own");
  const [overview, reported] = await Promise.all([
    reviews || writes
      ? loadAdmin<ContentOverviewResponse>("/v1/admin/content/overview")
      : null,
    held.has("comments.moderate")
      ? loadAdmin<ModerationListResponse>(REPORTED_COMMENTS)
      : null,
  ]);
  const items: AttentionItem[] = [];
  if (overview?.ok) {
    const { pendingReview, changesRequested } = overview.data.counts;
    if (reviews && pendingReview > 0) {
      items.push({
        key: "review",
        href: "/content?status=SUBMITTED",
        count: pendingReview,
        text: `${plural(pendingReview, "sermon is", "sermons are")} waiting for review`,
      });
    }
    if (!reviews && changesRequested > 0) {
      items.push({
        key: "changes",
        href: "/content?status=CHANGES_REQUESTED",
        count: changesRequested,
        text: `Changes were requested on ${plural(changesRequested, "sermon", "sermons")}`,
      });
    }
  }
  if (reported?.ok && reported.data.total > 0) {
    items.push({
      key: "comments",
      href: "/comments",
      count: reported.data.total,
      text: `${plural(reported.data.total, "comment was", "comments were")} reported`,
    });
  }
  return items;
}
