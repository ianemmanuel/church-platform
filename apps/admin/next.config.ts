import { securityHeaders } from "@repo/config/next/security-headers";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Workspace UI package ships TypeScript/CSS source; Next.js compiles it.
  transpilePackages: ["@repo/ui"],
  // A year-long reading plan is saved in one Server Action (default: 1 MB).
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  // Invitation links carry a Clerk ticket in the query string: keep it out
  // of the dev server's request log (production does not log requests).
  logging: { incomingRequests: { ignore: [/\/accept-invitation/] } },
  // The administration application must never be indexed by search engines.
  headers: () =>
    Promise.resolve([
      {
        source: "/:path*",
        headers: [
          ...securityHeaders,
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        // Ticket in the URL: never leak it as a referrer, never cache it.
        source: "/accept-invitation",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ]),
};

export default nextConfig;
