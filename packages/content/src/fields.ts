/**
 * Plain user-written text: the rules shared by plans, notes, comments,
 * announcements and display names.
 */

export type TextResult =
  { ok: true; value: string } | { ok: false; message: string };

// C0 controls except tab and newline, DEL, and bidirectional overrides.
const FORBIDDEN =
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  /[\u0000-\u0008\u000B-\u001F\u007F‪-‮⁦-⁩]/;

interface Bounds {
  label: string;
  max: number;
  /** 0 (the default) allows an empty value. */
  min?: number;
}

function bounded(value: string, { label, max, min = 0 }: Bounds): TextResult {
  if (FORBIDDEN.test(value)) {
    return {
      ok: false,
      message: `${label} contains characters that are not allowed.`,
    };
  }
  if (value.length < min || value.length > max) {
    return {
      ok: false,
      message:
        min === 0
          ? `${label} is limited to ${max} characters.`
          : `${label} must be ${min} to ${max} characters.`,
    };
  }
  return { ok: true, value };
}

/** One line: trimmed, runs of spaces collapsed, no line breaks. */
export function cleanLine(input: unknown, bounds: Bounds): TextResult {
  if (typeof input !== "string") {
    return { ok: false, message: `${bounds.label} must be text.` };
  }
  const value = input.trim().replace(/[ \t]+/g, " ");
  if (value.includes("\n") || value.includes("\r")) {
    return { ok: false, message: `${bounds.label} must be a single line.` };
  }
  return bounded(value, bounds);
}

/** Several lines: CRLF normalised, surrounding blank space trimmed. */
export function cleanText(input: unknown, bounds: Bounds): TextResult {
  if (typeof input !== "string") {
    return { ok: false, message: `${bounds.label} must be text.` };
  }
  return bounded(input.replace(/\r\n?/g, "\n").trim(), bounds);
}
