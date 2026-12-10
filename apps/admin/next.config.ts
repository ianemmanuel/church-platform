import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Workspace UI package ships TypeScript/CSS source; Next.js compiles it.
  transpilePackages: ["@repo/ui"],
  // The administration application must never be indexed by search engines.
  headers: () =>
    Promise.resolve([
      {
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ]),
};

export default nextConfig;
