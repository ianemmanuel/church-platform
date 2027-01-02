/**
 * The name the church uses for its Pastor and Contributors. It is shown as the
 * author of published sermons, so it must be readable, single-line text.
 */
import { cleanLine } from "./fields.js";

/** Characters allowed in each of the two names. */
export const OFFICIAL_NAME_MAX = 60;

export interface OfficialName {
  firstName: string;
  lastName: string;
}

export type OfficialNameResult =
  { ok: true; value: OfficialName } | { ok: false; message: string };

// Zero-width and other characters a reader cannot see.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/gu;

function checkPart(input: unknown, label: string) {
  const line = cleanLine(
    typeof input === "string"
      ? input.normalize("NFC").replace(INVISIBLE, "")
      : input,
    { label, min: 1, max: OFFICIAL_NAME_MAX },
  );
  if (!line.ok) return line;
  return /\p{L}/u.test(line.value) && !/[<>@/\\]/.test(line.value)
    ? line
    : ({ ok: false, message: `${label} is not a valid name.` } as const);
}

/** Both names are required. */
export function validateOfficialName(input: {
  firstName: unknown;
  lastName: unknown;
}): OfficialNameResult {
  const first = checkPart(input.firstName, "The first name");
  if (!first.ok) return first;
  const last = checkPart(input.lastName, "The last name");
  if (!last.ok) return last;
  return { ok: true, value: { firstName: first.value, lastName: last.value } };
}
