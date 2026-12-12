/** Bible reading plans. Numbered days; no calendar dates and no Bible text. */
import type { ScriptureReferenceDto } from "./content.js";

export type ReadingPlanStatus =
  "DRAFT" | "PUBLISHED" | "UNPUBLISHED" | "ARCHIVED";
export type ReadingPlanAction = "publish" | "unpublish" | "archive";

export interface PlanSummary {
  slug: string;
  title: string;
  description: string;
  dayCount: number;
  referenceCount: number;
}

export interface PublicPlanListResponse {
  items: PlanSummary[];
  page: number;
  pageSize: number;
  total: number;
}

export interface PlanDayDto {
  number: number;
  title: string | null;
  reflection: string | null;
  references: ScriptureReferenceDto[];
  /** Present only while the linked sermon is published. */
  sermon: { slug: string; title: string } | null;
}

export interface PublicPlan extends PlanSummary {
  days: PlanDayDto[];
}

export interface PlanEnrollmentDto {
  startedAt: string;
  completedAt: string | null;
  completedDays: number[];
}

export interface MemberPlan extends PublicPlan {
  /** The plan is still published (others can start it). */
  isListed: boolean;
  enrollment: PlanEnrollmentDto | null;
}

export interface MemberPlanSummary {
  slug: string;
  title: string;
  dayCount: number;
  completedCount: number;
  /** First unfinished day; null when the plan is complete. */
  nextDay: number | null;
  startedAt: string;
  completedAt: string | null;
  isListed: boolean;
}

export interface MemberPlanListResponse {
  items: MemberPlanSummary[];
}

// ---- Privileged -------------------------------------------------------------

export interface AdminPlanListItem {
  id: string;
  title: string;
  status: ReadingPlanStatus;
  dayCount: number;
  updatedAt: string;
}

export interface AdminPlanListResponse {
  items: AdminPlanListItem[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AdminPlanDay {
  number: number;
  title: string | null;
  reflection: string | null;
  sermonId: string | null;
  references: ScriptureReferenceDto[];
}

export interface AdminPlanDetail {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: ReadingPlanStatus;
  version: number;
  /** Published once: days can be corrected, not added or removed. */
  structureFrozen: boolean;
  actions: ReadingPlanAction[];
  canEdit: boolean;
  days: AdminPlanDay[];
}

export interface SermonOptionsResponse {
  items: { id: string; title: string }[];
}
