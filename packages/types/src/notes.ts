/** A member's private study notes. Only ever sent to their owner. */
import type { ScriptureReferenceDto } from "./content.js";

/** Unavailable: the linked content is no longer visible to this member. */
export type NoteSermonLink =
  { available: true; slug: string; title: string } | { available: false };

export type NotePlanLink =
  | { available: true; slug: string; title: string; day: number | null }
  | { available: false };

interface StudyNoteBase {
  id: string;
  title: string;
  tags: string[];
  scripture: ScriptureReferenceDto[];
  sermon: NoteSermonLink | null;
  plan: NotePlanLink | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudyNoteSummary extends StudyNoteBase {
  excerpt: string;
}

export interface StudyNote extends StudyNoteBase {
  body: string;
  version: number;
}

export interface StudyNoteListResponse {
  items: StudyNoteSummary[];
  page: number;
  pageSize: number;
  total: number;
  /** Every tag this member uses, for filtering. */
  tags: string[];
}
