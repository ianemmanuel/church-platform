import { clerkAuthProtection } from "@repo/config/eslint/clerk";
import { nextConfig } from "@repo/config/eslint/next";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextConfig,
  // The whole admin app is protected; only the sign-in page is public.
  ...clerkAuthProtection({ protected: ["app/**"], public: ["app/sign-in/**"] }),
];
