/**
 * SUPER_ADMIN revocation against REAL PostgreSQL (isolated throwaway schema).
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  ExternalIdentityStatus,
  IdentityDomain,
  UserStatus,
  type DatabaseClient,
} from "@repo/db";
import { resolvePrincipal } from "../authorization/principal.js";
import {
  createIsolatedDatabase,
  type IsolatedDatabase,
} from "../test-support/isolated-database.js";
import { createTestAccount } from "../test-support/privileged-accounts.js";
import { grantSuperAdmin } from "./super-admin-grant.js";
import { revokeSuperAdmin, type RevokeTarget } from "./super-admin-revoke.js";

const databaseUrl = process.env["DATABASE_URL"];
const skip =
  databaseUrl === undefined || databaseUrl === ""
    ? "DATABASE_URL not set"
    : false;

const ADMIN_ISSUER = "https://admin.clerk.test.invalid";
const PUBLIC_ISSUER = "https://public.clerk.test.invalid";

let isolated: IsolatedDatabase;
let db: DatabaseClient;

const yes = () => Promise.resolve(true);
const account = (
  options: Partial<Parameters<typeof createTestAccount>[1]> = {},
) => createTestAccount(db, { issuer: ADMIN_ISSUER, ...options });
const revoke = (
  subject: string,
  confirm: (target: RevokeTarget) => Promise<boolean> = yes,
) => revokeSuperAdmin(db, { issuer: ADMIN_ISSUER, subject, confirm });
/** Creates a SUPER_ADMIN directly (the grant command has its own tests). */
async function superAdmin(
  options: Partial<Parameters<typeof createTestAccount>[1]> = {},
) {
  const admin = await account(options);
  await db.superAdminGrant.create({
    data: {
      userId: admin.userId,
      bootstrapSlot: (await db.superAdminGrant.count()) === 0 ? true : null,
    },
  });
  return admin;
}

describe("SUPER_ADMIN revocation (isolated PostgreSQL)", { skip }, () => {
  before(async () => {
    isolated = await createIsolatedDatabase(databaseUrl ?? "");
    db = isolated.db;
  });
  after(() => isolated.drop());
  beforeEach(async () => {
    await db.superAdminGrant.deleteMany();
  });

  it("revokes after confirmation when another operational SUPER_ADMIN exists; authority ends on the next resolution", async () => {
    const keep = await superAdmin();
    const leaving = await superAdmin();
    let shown: unknown;
    const outcome = await revoke(leaving.subject, (target) => {
      shown = target;
      return Promise.resolve(true);
    });
    assert.deepEqual(outcome, { kind: "revoked", userId: leaving.userId });
    assert.deepEqual(shown, {
      subject: leaving.subject,
      userId: leaving.userId,
      name: "Test Account",
      email: leaving.email,
    });
    const principal = await resolvePrincipal(db, {
      issuer: ADMIN_ISSUER,
      subject: leaving.subject,
    });
    assert.deepEqual(principal.roles, []);
    assert.equal(principal.permissions.size, 0);
    assert.equal(await db.superAdminGrant.count(), 1);
    assert.notEqual(
      await db.superAdminGrant.findUnique({ where: { userId: keep.userId } }),
      null,
    );
  });

  it("refuses to revoke the last operational SUPER_ADMIN, with or without other (non-operational) grants", async () => {
    const only = await superAdmin();
    assert.deepEqual(await revoke(only.subject), {
      kind: "refused",
      reason: "LAST_SUPER_ADMIN",
    });
    // A second grant that is banned, suspended or deleted does not count.
    await superAdmin({ identityStatus: ExternalIdentityStatus.BANNED });
    await superAdmin({ userStatus: UserStatus.SUSPENDED });
    await superAdmin({ identityStatus: ExternalIdentityStatus.DELETED });
    assert.deepEqual(await revoke(only.subject), {
      kind: "refused",
      reason: "LAST_SUPER_ADMIN",
    });
    assert.equal(await db.superAdminGrant.count(), 4);
  });

  it("a non-operational holder can be revoked while an operational one remains", async () => {
    await superAdmin();
    const banned = await superAdmin({
      identityStatus: ExternalIdentityStatus.BANNED,
    });
    assert.deepEqual(await revoke(banned.subject), {
      kind: "revoked",
      userId: banned.userId,
    });
  });

  it("is idempotent and does not ask when the account is not a SUPER_ADMIN", async () => {
    await superAdmin();
    const other = await account();
    let asked = false;
    const outcome = await revoke(other.subject, () => {
      asked = true;
      return Promise.resolve(true);
    });
    assert.deepEqual(outcome, { kind: "not-granted", userId: other.userId });
    assert.equal(asked, false);
    const leaving = await superAdmin();
    assert.equal((await revoke(leaving.subject)).kind, "revoked");
    assert.deepEqual(await revoke(leaving.subject), {
      kind: "not-granted",
      userId: leaving.userId,
    });
  });

  it("refuses without explicit confirmation", async () => {
    await superAdmin();
    const leaving = await superAdmin();
    assert.deepEqual(
      await revoke(leaving.subject, () => Promise.resolve(false)),
      { kind: "refused", reason: "NOT_CONFIRMED" },
    );
    assert.equal(await db.superAdminGrant.count(), 2);
  });

  it("refuses invalid targets: malformed ID (including an email), unknown, other application, public domain", async () => {
    await superAdmin();
    assert.deepEqual(await revoke("someone@example.com"), {
      kind: "refused",
      reason: "INVALID_USER_ID",
    });
    assert.deepEqual(await revoke("user_doesNotExist0001"), {
      kind: "refused",
      reason: "IDENTITY_NOT_FOUND",
    });
    const foreign = await createTestAccount(db, {
      issuer: PUBLIC_ISSUER,
      domain: IdentityDomain.PUBLIC,
    });
    assert.deepEqual(await revoke(foreign.subject), {
      kind: "refused",
      reason: "IDENTITY_NOT_FOUND",
    });
    const member = await account({ domain: IdentityDomain.PUBLIC });
    assert.deepEqual(await revoke(member.subject), {
      kind: "refused",
      reason: "NOT_PRIVILEGED",
    });
  });

  it("concurrent revocations of the two SUPER_ADMINs: exactly one succeeds, one operational admin always remains", async () => {
    const a = await superAdmin();
    const b = await superAdmin();
    const outcomes = await Promise.all([revoke(a.subject), revoke(b.subject)]);
    assert.equal(outcomes.filter((o) => o.kind === "revoked").length, 1);
    assert.equal(
      outcomes.filter(
        (o) => o.kind === "refused" && o.reason === "LAST_SUPER_ADMIN",
      ).length,
      1,
    );
    assert.equal(await db.superAdminGrant.count(), 1);
  });

  it("the other admin becoming banned during confirmation is re-checked inside the transaction", async () => {
    const other = await superAdmin();
    const leaving = await superAdmin();
    const outcome = await revoke(leaving.subject, async () => {
      await db.externalIdentity.update({
        where: {
          issuer_subject: { issuer: ADMIN_ISSUER, subject: other.subject },
        },
        data: { status: ExternalIdentityStatus.BANNED, banned: true },
      });
      return true;
    });
    assert.deepEqual(outcome, { kind: "refused", reason: "LAST_SUPER_ADMIN" });
    assert.equal(await db.superAdminGrant.count(), 2);
  });

  it("after revoking the bootstrap holder, bootstrap stays refused and --additional still works", async () => {
    const first = await account();
    await grantSuperAdmin(db, {
      issuer: ADMIN_ISSUER,
      subject: first.subject,
      mode: "bootstrap",
      confirm: yes,
    });
    const second = await account();
    await grantSuperAdmin(db, {
      issuer: ADMIN_ISSUER,
      subject: second.subject,
      mode: "additional",
      confirm: yes,
    });
    assert.equal((await revoke(first.subject)).kind, "revoked");
    const third = await account();
    assert.deepEqual(
      await grantSuperAdmin(db, {
        issuer: ADMIN_ISSUER,
        subject: third.subject,
        mode: "bootstrap",
        confirm: yes,
      }),
      { kind: "refused", reason: "SUPER_ADMIN_EXISTS" },
    );
    assert.equal(
      (
        await grantSuperAdmin(db, {
          issuer: ADMIN_ISSUER,
          subject: third.subject,
          mode: "additional",
          confirm: yes,
        })
      ).kind,
      "granted",
    );
  });
});
