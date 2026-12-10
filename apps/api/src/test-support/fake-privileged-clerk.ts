/**
 * TEST-ONLY in-memory stand-in for the privileged Clerk application's
 * Backend API (see PrivilegedClerkApi). Lets tests accept, revoke and expire
 * invitations "at Clerk" and inject failures.
 */
import { ClerkAPIResponseError } from "@clerk/backend/errors";
import type {
  ClerkInvitationStatus,
  ClerkInvitationSummary,
  CreateClerkInvitationParams,
  PrivilegedClerkApi,
} from "../clerk/privileged-clerk-api.js";

interface StoredInvitation {
  id: string;
  email: string;
  status: ClerkInvitationStatus;
  invitationRef: string | undefined;
  redirectUrl: string;
}

export interface FakeClerkFailures {
  countUsers?: Error | undefined;
  create?: Error | undefined;
  list?: Error | undefined;
  revoke?: Error | undefined;
}

export const clerkApiError = (status: number, code: string) =>
  new ClerkAPIResponseError("request failed", {
    status,
    data: [{ code, message: code, long_message: code }],
  });

export function createFakePrivilegedClerk() {
  const invitations = new Map<string, StoredInvitation>();
  const userEmails = new Set<string>();
  const failures: FakeClerkFailures = {};
  const created: CreateClerkInvitationParams[] = [];
  let sequence = 0;
  /** When set, createInvitation stores the invitation but then throws (lost response). */
  let failAfterCreate: Error | undefined;

  const summary = (i: StoredInvitation): ClerkInvitationSummary => ({
    id: i.id,
    emailAddress: i.email,
    status: i.status,
    invitationRef: i.invitationRef,
  });
  const failIf = (error: Error | undefined) =>
    error === undefined ? Promise.resolve() : Promise.reject(error);

  const api: PrivilegedClerkApi = {
    countUsers: () => failIf(failures.countUsers).then(() => userEmails.size),
    countUsersWithEmail: (email) =>
      failIf(failures.countUsers).then(() => (userEmails.has(email) ? 1 : 0)),
    listInvitations: ({ status, query }) =>
      failIf(failures.list).then(() =>
        [...invitations.values()]
          .filter(
            (i) =>
              (status === undefined || i.status === status) &&
              (query === undefined || i.email === query),
          )
          .map(summary),
      ),
    async createInvitation(params) {
      await failIf(failures.create);
      const id = `inv_fake_${++sequence}`;
      invitations.set(id, {
        id,
        email: params.email,
        status: "pending",
        invitationRef: params.invitationRef,
        redirectUrl: params.redirectUrl,
      });
      created.push(params);
      if (failAfterCreate !== undefined) throw failAfterCreate;
      return { id };
    },
    async revokeInvitation(id) {
      await failIf(failures.revoke);
      const invitation = invitations.get(id);
      if (invitation?.status !== "pending")
        throw clerkApiError(400, "invitation_not_pending");
      invitation.status = "revoked";
    },
  };

  return {
    api,
    failures,
    created,
    invitations,
    userEmails,
    setFailAfterCreate(error: Error | undefined) {
      failAfterCreate = error;
    },
    /** The invitee completes sign-up at Clerk. */
    accept(clerkInvitationId: string) {
      const invitation = invitations.get(clerkInvitationId);
      if (invitation === undefined) throw new Error("unknown invitation");
      invitation.status = "accepted";
      userEmails.add(invitation.email);
    },
    setStatus(clerkInvitationId: string, status: ClerkInvitationStatus) {
      const invitation = invitations.get(clerkInvitationId);
      if (invitation === undefined) throw new Error("unknown invitation");
      invitation.status = status;
    },
    byRef(invitationRef: string) {
      return [...invitations.values()].find(
        (i) => i.invitationRef === invitationRef,
      );
    },
  };
}

export type FakePrivilegedClerk = ReturnType<typeof createFakePrivilegedClerk>;
