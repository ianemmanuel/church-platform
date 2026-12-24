/**
 * Response headers both Next.js apps send on every route.
 *
 * The Content-Security-Policy is deliberately narrow: it forbids framing,
 * plug-ins, a rewritten base URL and cross-origin form posts. It does NOT
 * restrict scripts, styles, images or connections: doing that safely with
 * Clerk and Supabase needs per-request nonces and testing against the
 * production domains. HSTS belongs to the deployment that terminates TLS.
 */
export const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value:
      "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];
