/**
 * The PRIVILEGED (admin) Clerk application's Backend API, reduced to what the
 * platform needs. Bound to CLERK_ADMIN_SECRET_KEY only; the public
 * application's key is never accepted here.
 *
 * Invitation URLs (which embed a sign-up ticket) are deliberately dropped:
 * nothing returned from this module can leak a ticket into logs or output.
 */
import { createClerkClient } from "@clerk/backend";
import { z } from "zod";

export type ClerkInvitationStatus =
  "pending" | "accepted" | "revoked" | "expired";

export interface ClerkInvitationSummary {
  id: string;
  emailAddress: string;
  status: ClerkInvitationStatus;
  /** Our opaque reference (public metadata `invitationRef`), if present. */
  invitationRef: string | undefined;
}

export interface CreateClerkInvitationParams {
  email: string;
  /** Where Clerk sends the invitee (with `__clerk_ticket`). */
  redirectUrl: string;
  /** Opaque lookup reference copied into the user's public metadata. */
  invitationRef?: string;
  expiresInDays: number;
}

export interface PrivilegedClerkApi {
  countUsers(): Promise<number>;
  countUsersWithEmail(email: string): Promise<number>;
  listInvitations(params: {
    status?: ClerkInvitationStatus;
    query?: string;
  }): Promise<ClerkInvitationSummary[]>;
  createInvitation(
    params: CreateClerkInvitationParams,
  ): Promise<{ id: string }>;
  revokeInvitation(clerkInvitationId: string): Promise<void>;
}

export interface PrivilegedClerkConfig {
  secretKey: string;
  /** "test" or "live", from the key prefix (not secret). */
  mode: "test" | "live";
}

export function privilegedClerkConfig(
  secretKey: string,
): PrivilegedClerkConfig {
  return {
    secretKey,
    mode: secretKey.startsWith("sk_live_") ? "live" : "test",
  };
}

/** Public-metadata key holding our invitation id. Never carries authority. */
export const INVITATION_REF_KEY = "invitationRef";

const uuid = z.uuid();

/** Reads our reference from Clerk public metadata; anything else is ignored. */
export function readInvitationRef(metadata: unknown): string | undefined {
  if (typeof metadata !== "object" || metadata === null) return undefined;
  const value: unknown = Reflect.get(metadata, INVITATION_REF_KEY);
  return uuid.safeParse(value).success ? (value as string) : undefined;
}

export function createPrivilegedClerkApi(
  config: PrivilegedClerkConfig,
  createClient: typeof createClerkClient = createClerkClient,
): PrivilegedClerkApi {
  const clerk = createClient({ secretKey: config.secretKey });
  return {
    countUsers: () => clerk.users.getCount(),
    countUsersWithEmail: (email) =>
      clerk.users.getCount({ emailAddress: [email] }),
    async listInvitations({ status, query }) {
      const { data } = await clerk.invitations.getInvitationList({
        limit: 100,
        ...(status === undefined ? {} : { status }),
        ...(query === undefined ? {} : { query }),
      });
      return data.map((invitation) => ({
        id: invitation.id,
        emailAddress: invitation.emailAddress,
        status: invitation.status,
        invitationRef: readInvitationRef(invitation.publicMetadata),
      }));
    },
    async createInvitation({
      email,
      redirectUrl,
      invitationRef,
      expiresInDays,
    }) {
      const invitation = await clerk.invitations.createInvitation({
        emailAddress: email,
        redirectUrl,
        notify: true,
        ignoreExisting: false,
        expiresInDays,
        // Only an opaque reference; the database row is authoritative.
        ...(invitationRef === undefined
          ? {}
          : { publicMetadata: { [INVITATION_REF_KEY]: invitationRef } }),
      });
      return { id: invitation.id };
    },
    async revokeInvitation(clerkInvitationId) {
      await clerk.invitations.revokeInvitation(clerkInvitationId);
    },
  };
}

const emailSchema = z.email().max(320);

/** Trimmed, lower-cased and validated; undefined if not an email address. */
export function normalizeEmail(input: string): string | undefined {
  const candidate = input.trim().toLowerCase();
  return emailSchema.safeParse(candidate).success ? candidate : undefined;
}

/** `<admin origin>/accept-invitation`: the page that handles Clerk's ticket. */
export function invitationRedirectUrl(adminAppOrigin: string): string {
  return new URL("/accept-invitation", adminAppOrigin).toString();
}
