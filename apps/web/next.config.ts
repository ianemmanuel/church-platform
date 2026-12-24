import { securityHeaders } from "@repo/config/next/security-headers";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Workspace UI package ships TypeScript/CSS source; Next.js compiles it.
  transpilePackages: ["@repo/ui"],
  headers: () =>
    Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
};

export default nextConfig;
