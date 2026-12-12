/**
 * What the caller's PERMISSIONS (never roles, never the client) allow in the
 * content area. Pure functions over the Principal built per request.
 */
import {
  AuthorizationError,
  type Principal,
} from "../authorization/principal.js";

type Authenticated = Principal & { userId: string };

const has = (
  p: Principal,
  key: Parameters<Principal["permissions"]["has"]>[0],
) => p.permissions.has(key);

/** May write messages of their own (create drafts, upload covers). */
export const canAuthor = (p: Principal): boolean =>
  p.userId !== null && (has(p, "content.submit") || has(p, "content.edit_own"));

/**
 * Editorial authority: may edit any message they can see. It takes BOTH
 * review and publish (the Pastor's full editorial permissions, and
 * SUPER_ADMIN). `content.edit_assigned` is deliberately not part of this: it
 * needs per-item assignments that do not exist yet, so it grants nothing.
 */
export const isEditor = (p: Principal): boolean =>
  p.userId !== null && has(p, "content.review") && has(p, "content.publish");

export const canReview = (p: Principal): boolean =>
  p.userId !== null && has(p, "content.review");

export const canPublish = (p: Principal): boolean =>
  p.userId !== null && has(p, "content.publish");

/** Any content permission at all: may use the content area. */
export const hasContentAccess = (p: Principal): boolean =>
  canAuthor(p) || canReview(p) || canPublish(p);

/** Service-layer guard: uploads and drafts need authoring (or editing) rights. */
export function assertContentAuthor(
  principal: Principal,
): asserts principal is Authenticated {
  if (
    !(canAuthor(principal) || isEditor(principal)) ||
    principal.userId === null
  ) {
    throw new AuthorizationError("content.submit");
  }
}

export function assertContentAccess(
  principal: Principal,
): asserts principal is Authenticated {
  if (!hasContentAccess(principal) || principal.userId === null) {
    throw new AuthorizationError("content.submit");
  }
}
