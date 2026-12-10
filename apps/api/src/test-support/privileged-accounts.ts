/**
 * TEST-ONLY: creates synchronised accounts directly in an isolated database,
 * as webhook synchronisation would (user + external identity).
 */
import { randomBytes } from "node:crypto";
import {
  ExternalIdentityStatus,
  IdentityDomain,
  UserStatus,
  type DatabaseClient,
} from "@repo/db";

export interface TestAccount {
  userId: string;
  identityId: string;
  subject: string;
  email: string;
}

export async function createTestAccount(
  db: DatabaseClient,
  options: {
    issuer: string;
    domain?: IdentityDomain;
    name?: string;
    email?: string;
    identityStatus?: ExternalIdentityStatus;
    userStatus?: UserStatus;
  },
): Promise<TestAccount> {
  const subject = `user_${randomBytes(10).toString("hex")}`;
  const email =
    options.email ?? `${subject.slice(5, 15)}@example.com`.toLowerCase();
  const domain = options.domain ?? IdentityDomain.ADMIN;
  const identityStatus =
    options.identityStatus ?? ExternalIdentityStatus.ACTIVE;
  const user = await db.user.create({
    data: {
      domain,
      firstName: options.name ?? "Test",
      lastName: "Account",
      status: options.userStatus ?? UserStatus.ACTIVE,
    },
  });
  const identity = await db.externalIdentity.create({
    data: {
      domain,
      issuer: options.issuer,
      subject,
      primaryEmail:
        identityStatus === ExternalIdentityStatus.DELETED ? null : email,
      status: identityStatus,
      banned: identityStatus === ExternalIdentityStatus.BANNED,
      deletedAt:
        identityStatus === ExternalIdentityStatus.DELETED ? new Date() : null,
      lastEventAt: new Date(),
      userId: user.id,
    },
  });
  return { userId: user.id, identityId: identity.id, subject, email };
}
