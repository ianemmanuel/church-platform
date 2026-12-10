import { clerkAuthProtection } from "@repo/config/eslint/clerk";
import { nextConfig } from "@repo/config/eslint/next";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextConfig,
  // The public app is public by default; member-only areas are listed here.
  ...clerkAuthProtection({ protected: ["app/account/**"] }),
];
