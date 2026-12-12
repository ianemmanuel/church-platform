import { PLAN_LIMITS, type ScriptureReference } from "@repo/content";
import {
  invalidField,
  lineField,
  scriptureList,
  textField,
} from "../infrastructure/input.js";

export interface PlanDayInput {
  title: string | null;
  reflection: string | null;
  sermonId: string | null;
  references: ScriptureReference[];
}

export interface PlanFields {
  title?: string;
  description?: string;
  days?: PlanDayInput[];
}

export interface RawPlanFields {
  title?: unknown;
  description?: unknown;
  days?: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function day(value: unknown, number: number): PlanDayInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalidField("days", `Day ${number} is not valid.`);
  }
  const raw = value as Record<string, unknown>;
  const known = ["title", "reflection", "sermonId", "references"];
  if (Object.keys(raw).some((key) => !known.includes(key))) {
    throw invalidField("days", `Day ${number} has unknown fields.`);
  }
  const optional = (v: unknown) => v === undefined || v === null || v === "";
  const sermonId = raw["sermonId"];
  if (
    !optional(sermonId) &&
    (typeof sermonId !== "string" || !UUID.test(sermonId))
  ) {
    throw invalidField("days", `Day ${number}: unknown sermon.`);
  }
  return {
    title: optional(raw["title"])
      ? null
      : lineField(raw["title"], `Day ${number} title`, {
          max: PLAN_LIMITS.dayTitle,
        }) || null,
    reflection: optional(raw["reflection"])
      ? null
      : textField(raw["reflection"], `Day ${number} reflection`, {
          max: PLAN_LIMITS.reflection,
        }) || null,
    sermonId: optional(sermonId) ? null : sermonId,
    references: scriptureList(
      raw["references"] ?? [],
      PLAN_LIMITS.referencesPerDay,
      `Day ${number}`,
    ),
  };
}

export function normalizePlan(raw: RawPlanFields): PlanFields {
  const out: PlanFields = {};
  if (raw.title !== undefined) {
    out.title = lineField(raw.title, "title", {
      min: 1,
      max: PLAN_LIMITS.title,
    });
  }
  if (raw.description !== undefined) {
    out.description = textField(raw.description, "description", {
      max: PLAN_LIMITS.description,
    });
  }
  if (raw.days !== undefined) {
    if (!Array.isArray(raw.days) || raw.days.length > PLAN_LIMITS.days) {
      throw invalidField(
        "days",
        `A plan has at most ${PLAN_LIMITS.days} days.`,
      );
    }
    out.days = (raw.days as unknown[]).map((value, i) => day(value, i + 1));
  }
  return out;
}
