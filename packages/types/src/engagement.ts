/** Anonymous, aggregate engagement. Nothing here identifies a reader. */

export type EngagementKindDto = "VIEW" | "READ";

export interface AnalyticsResponse {
  days: 7 | 30 | 90;
  /** First and last UTC day included (YYYY-MM-DD). */
  from: string;
  to: string;
  totals: {
    views: number;
    reads: number;
    planEnrollments: number;
    planCompletions: number;
  };
  daily: { day: string; views: number; reads: number }[];
  topSermons: {
    slug: string;
    title: string;
    views: number;
    reads: number;
  }[];
}
