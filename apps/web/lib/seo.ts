/**
 * Absolute addresses for search engines and link previews. `SITE_URL` is the
 * public origin of this app. Production never guesses it: without it there
 * are no canonical links and the sitemap is empty.
 */
import type { Metadata } from "next";

export function siteUrl(): URL | null {
  const configured = process.env["SITE_URL"];
  if (configured !== undefined && configured !== "") return new URL(configured);
  return process.env.NODE_ENV === "production"
    ? null
    : new URL("http://localhost:3000");
}

export const absoluteUrl = (path: string): string | null => {
  const base = siteUrl();
  return base === null ? null : new URL(path, base).toString();
};

/** Spread into a page's metadata. */
export function canonical(path: string): Pick<Metadata, "alternates"> {
  const url = absoluteUrl(path);
  return url === null ? {} : { alternates: { canonical: url } };
}
