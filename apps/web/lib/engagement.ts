/**
 * Anonymous sermon engagement. No account and no cookie is involved: a random
 * identifier, kept in this browser for one day only, lets the API count a
 * sermon once per day. The figures are approximate.
 */
const KEY = "engagement-visitor";

/** Today's identifier; a new one replaces yesterday's. */
export function visitorId(
  storage: Pick<Storage, "getItem" | "setItem">,
  today: string,
  create: () => string,
): string {
  const [day, id] = (storage.getItem(KEY) ?? "").split(":");
  if (day === today && id) return id;
  const next = create();
  storage.setItem(KEY, `${today}:${next}`);
  return next;
}

/**
 * Visible seconds before a sermon counts as read: 40% of its reading time,
 * and never less than 20 seconds.
 */
export const requiredSeconds = (readingMinutes: number): number =>
  Math.max(20, Math.round(readingMinutes * 60 * 0.4));
