/**
 * The browser-side Supabase settings: project URL and PUBLISHABLE key only.
 * A secret or service-role key must never be configured here (everything
 * `NEXT_PUBLIC_*` is shipped to every visitor's browser), so such a value is
 * treated as "not configured" rather than used.
 */
export interface SupabasePublicConfig {
  url: string;
  key: string;
}

/** True for `sb_secret_…` keys and for legacy JWTs whose role is service_role. */
export function looksSecret(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const payload = key.split(".")[1];
  if (key.startsWith("eyJ") && payload !== undefined) {
    try {
      const claims = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf8"),
      ) as { role?: unknown };
      return claims.role === "service_role";
    } catch {
      return false;
    }
  }
  return false;
}

export function supabasePublicConfig(
  url: string | undefined,
  key: string | undefined,
): SupabasePublicConfig | null {
  if (!url || !key || looksSecret(key)) return null;
  // Only the ORIGIN is the project URL. People often paste the dashboard's
  // REST endpoint (`…supabase.co/rest/v1/`) or add a trailing slash; both make
  // the Storage client request `/rest/v1/storage/v1/…`, which Supabase routes
  // to the wrong service (PGRST125). Reduce whatever was pasted to its origin.
  let origin: string;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
      return null;
    }
    origin = parsed.origin;
  } catch {
    return null;
  }
  return { url: origin, key: key.trim() };
}
