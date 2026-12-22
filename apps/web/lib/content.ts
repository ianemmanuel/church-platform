import "server-only";
import type {
  PublicAnnouncement,
  PublicAnnouncementListResponse,
  PublicFacetsResponse,
  PublicMessage,
  PublicMessageListResponse,
  PublicPlan,
  PublicPlanListResponse,
} from "@repo/types";

/**
 * Reads PUBLISHED content from the Express API (`/v1/content`). These routes
 * need no account: this app never holds a privileged credential, and a draft
 * or unpublished message simply does not exist as far as this client can see.
 *
 * Responses are cached for a minute (the API sets the same freshness hint),
 * far less than the lifetime of the signed cover-image URLs they contain.
 */
const REVALIDATE_SECONDS = 60;

export class ContentUnavailableError extends Error {
  constructor() {
    super("The content service is unavailable.");
    this.name = "ContentUnavailableError";
  }
}

function baseUrl(): string {
  const url = process.env["NEXT_PUBLIC_API_URL"];
  if (url === undefined || url === "") {
    throw new ContentUnavailableError();
  }
  return url.replace(/\/+$/, "");
}

async function read<T>(path: string): Promise<T | null> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/v1/content${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate: REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ContentUnavailableError();
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new ContentUnavailableError();
  return (await response.json()) as T;
}

export interface SermonQuery {
  q?: string | undefined;
  topic?: string | undefined;
  book?: string | undefined;
  sort?: string | undefined;
  page: number;
}

export async function listSermons(
  query: SermonQuery,
): Promise<PublicMessageListResponse> {
  const params = new URLSearchParams({ page: String(query.page) });
  if (query.q) params.set("q", query.q);
  if (query.topic) params.set("topic", query.topic);
  if (query.book) params.set("book", query.book);
  if (query.sort) params.set("sort", query.sort);
  const result = await read<PublicMessageListResponse>(
    `/messages?${params.toString()}`,
  );
  if (result === null) throw new ContentUnavailableError();
  return result;
}

export async function getSermon(slug: string): Promise<PublicMessage | null> {
  return read<PublicMessage>(`/messages/${encodeURIComponent(slug)}`);
}

export async function getFacets(): Promise<PublicFacetsResponse> {
  const result = await read<PublicFacetsResponse>("/facets");
  if (result === null) throw new ContentUnavailableError();
  return result;
}

export async function listPlans(
  page: number,
  pageSize = 12,
): Promise<PublicPlanListResponse> {
  const result = await read<PublicPlanListResponse>(
    `/plans?page=${page}&pageSize=${pageSize}`,
  );
  if (result === null) throw new ContentUnavailableError();
  return result;
}

export async function getPlan(slug: string): Promise<PublicPlan | null> {
  return read<PublicPlan>(`/plans/${encodeURIComponent(slug)}`);
}

export async function listAnnouncements(
  page: number,
  pageSize = 10,
): Promise<PublicAnnouncementListResponse> {
  const result = await read<PublicAnnouncementListResponse>(
    `/announcements?page=${page}&pageSize=${pageSize}`,
  );
  if (result === null) throw new ContentUnavailableError();
  return result;
}

export async function getAnnouncement(
  slug: string,
): Promise<PublicAnnouncement | null> {
  return read<PublicAnnouncement>(`/announcements/${encodeURIComponent(slug)}`);
}

const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "long",
  timeZone: "UTC",
});
export const formatDate = (iso: string): string =>
  dateFormat.format(new Date(iso));

const shortDateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
});
export const formatShortDate = (iso: string): string =>
  shortDateFormat.format(new Date(iso));

const monthFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  timeZone: "UTC",
});
/** For calendar tiles: "May" and "19". */
export const dateParts = (iso: string) => {
  const date = new Date(iso);
  return { month: monthFormat.format(date), day: String(date.getUTCDate()) };
};
