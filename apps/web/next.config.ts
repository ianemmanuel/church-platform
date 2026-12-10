import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Workspace UI package ships TypeScript/CSS source; Next.js compiles it.
  transpilePackages: ["@repo/ui"],
};

export default nextConfig;
