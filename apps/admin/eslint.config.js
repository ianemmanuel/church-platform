import { clerkAuthProtection } from "@repo/config/eslint/clerk";
import { nextConfig } from "@repo/config/eslint/next";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextConfig,
  // The whole admin app is protected; only sign-in and invitation acceptance
  // (the invitee has no account yet) are public.
  ...clerkAuthProtection({
    protected: ["app/**"],
    public: ["app/sign-in/**", "app/accept-invitation/**"],
  }),
];
