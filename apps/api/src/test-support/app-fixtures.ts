import type { RateLimitSettings } from "../http/rate-limit/limiters.js";
import type { ClerkIdentitySync } from "../identity-sync/clerk-identity-sync.js";

/** Limits high enough that tests not about rate limiting never hit them. */
export const generousRateLimits: RateLimitSettings = {
  globalPerMinute: 100_000,
  publicPerMinute: 100_000,
  adminPerMinute: 100_000,
  publicAuthFailuresPer15Minutes: 100_000,
  adminAuthFailuresPer15Minutes: 100_000,
  publicIdentityPerMinute: 100_000,
  adminIdentityPerMinute: 100_000,
  webhookPerMinute: 100_000,
  contentPerMinute: 100_000,
  memberWritePerMinute: 100_000,
  commentWritePerMinute: 100_000,
  engagementPerMinute: 100_000,
  directoryReadPerMinute: 100_000,
};

/** For apps whose test never reaches the webhook processing step. */
export const unusedIdentitySync: ClerkIdentitySync = {
  process: () => Promise.reject(new Error("identity sync must not be called")),
};

/** Webhook endpoints left unconfigured (they answer 503). */
export const unconfiguredWebhooks = {
  public: {
    issuer: "https://public.clerk.test.invalid",
    signingSecret: undefined,
  },
  privileged: {
    issuer: "https://admin.clerk.test.invalid",
    signingSecret: undefined,
  },
};
