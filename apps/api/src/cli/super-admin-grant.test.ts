/**
 * SUPER_ADMIN bootstrap against REAL PostgreSQL (isolated throwaway schema).
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  ExternalIdentityStatus,
  IdentityDomain,
  UserStatus,
  type DatabaseClient,
} from "@repo/db";
import { ALL_PERMISSIONS } from "../authorization/permissions.js";
import { resolvePrincipal } from "../authorization/principal.js";
import {
  createIsolatedDatabase,
  type IsolatedDatabase,
} from "../test-support/isolated-database.js";
import { createTestAccount } from "../test-support/privileged-accounts.js";
import {
  grantSuperAdmin,
  type GrantMode,
  type GrantTarget,
} from "./super-admin-grant.js";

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
const grant = (
  subject: string,
  mode: GrantMode = "bootstrap",
  confirm: (target: GrantTarget) => Promise<boolean> = yes,
) => grantSuperAdmin(db, { issuer: ADMIN_ISSUER, subject, mode, confirm });
const account = (
  options: Partial<Parameters<typeof createTestAccount>[1]> = {},
) => createTestAccount(db, { issuer: ADMIN_ISSUER, ...options });

describe(
  "SUPER_ADMIN bootstrap command (isolated PostgreSQL)",
  { skip },
  () => {
    before(async () => {
      isolated = await createIsolatedDatabase(databaseUrl ?? "");
      db = isolated.db;
    });
    after(() => isolated.drop());
    beforeEach(async () => {
      await db.superAdminGrant.deleteMany();
    });

    it("grants SUPER_ADMIN to a verified privileged account after confirmation; then every permission applies", async () => {
      const admin = await account({ name: "Owner" });
      let shown: unknown;
      const outcome = await grant(admin.subject, "bootstrap", (target) => {
        shown = target;
        return Promise.resolve(true);
      });
      assert.deepEqual(outcome, {
        kind: "granted",
        userId: admin.userId,
        mode: "bootstrap",
      });
      assert.deepEqual(shown, {
        subject: admin.subject,
        userId: admin.userId,
        name: "Owner Account",
        email: admin.email,
        mode: "bootstrap",
      });
      const principal = await resolvePrincipal(db, {
        issuer: ADMIN_ISSUER,
        subject: admin.subject,
      });
      assert.deepEqual(principal.roles, ["SUPER_ADMIN"]);
      assert.deepEqual(
        [...principal.permissions].sort(),
        [...ALL_PERMISSIONS].sort(),
      );
    });

    it("is idempotent: an already-granted account is reported, not granted twice, without asking", async () => {
      const admin = await account();
      await grant(admin.subject);
      let asked = false;
      const again = await grant(admin.subject, "bootstrap", () => {
        asked = true;
        return Promise.resolve(true);
      });
      assert.deepEqual(again, {
        kind: "already-granted",
        userId: admin.userId,
      });
      assert.equal(asked, false);
      assert.equal(await db.superAdminGrant.count(), 1);
    });

    it("refuses without explicit confirmation", async () => {
      const admin = await account();
      const outcome = await grant(admin.subject, "bootstrap", () =>
        Promise.resolve(false),
      );
      assert.deepEqual(outcome, { kind: "refused", reason: "NOT_CONFIRMED" });
      assert.equal(await db.superAdminGrant.count(), 0);
    });

    it("refuses invalid targets: malformed ID, unknown, public-application identity, banned, deleted, suspended, deactivated", async () => {
      const cases: [string, Promise<string>][] = [
        ["INVALID_USER_ID", Promise.resolve("someone@example.com")],
        ["IDENTITY_NOT_FOUND", Promise.resolve("user_doesNotExist0001")],
        // Same Clerk user ID format, but from the PUBLIC application: never found.
        [
          "IDENTITY_NOT_FOUND",
          createTestAccount(db, {
            issuer: PUBLIC_ISSUER,
            domain: IdentityDomain.PUBLIC,
          }).then((a) => a.subject),
        ],
        [
          "NOT_PRIVILEGED",
          account({ domain: IdentityDomain.PUBLIC }).then((a) => a.subject),
        ],
        [
          "IDENTITY_BANNED",
          account({ identityStatus: ExternalIdentityStatus.BANNED }).then(
            (a) => a.subject,
          ),
        ],
        [
          "IDENTITY_DELETED",
          account({ identityStatus: ExternalIdentityStatus.DELETED }).then(
            (a) => a.subject,
          ),
        ],
        [
          "USER_NOT_ACTIVE",
          account({ userStatus: UserStatus.SUSPENDED }).then((a) => a.subject),
        ],
        [
          "USER_NOT_ACTIVE",
          account({ userStatus: UserStatus.DEACTIVATED }).then(
            (a) => a.subject,
          ),
        ],
      ];
      for (const [reason, subject] of cases) {
        const outcome = await grant(await subject);
        assert.deepEqual(outcome, { kind: "refused", reason }, reason);
      }
      assert.equal(await db.superAdminGrant.count(), 0);
    });

    it("bootstrap runs once; another SUPER_ADMIN needs the explicit additional operation", async () => {
      const first = await account();
      const second = await account();
      assert.deepEqual(await grant(second.subject, "additional"), {
        kind: "refused",
        reason: "NO_SUPER_ADMIN_YET",
      });
      await grant(first.subject);
      assert.deepEqual(await grant(second.subject), {
        kind: "refused",
        reason: "SUPER_ADMIN_EXISTS",
      });
      assert.deepEqual(await grant(second.subject, "additional"), {
        kind: "granted",
        userId: second.userId,
        mode: "additional",
      });
      assert.equal(await db.superAdminGrant.count(), 2);
    });

    it("concurrent bootstrap runs: exactly one account becomes SUPER_ADMIN", async () => {
      const accounts = await Promise.all(
        Array.from({ length: 6 }, () => account()),
      );
      const outcomes = await Promise.all(accounts.map((a) => grant(a.subject)));
      assert.equal(outcomes.filter((o) => o.kind === "granted").length, 1);
      assert.equal(
        outcomes.filter(
          (o) => o.kind === "refused" && o.reason === "SUPER_ADMIN_EXISTS",
        ).length,
        5,
      );
      assert.equal(await db.superAdminGrant.count(), 1);
    });

    it("concurrent runs for the same account: one grant, the rest report already granted", async () => {
      const admin = await account();
      const outcomes = await Promise.all(
        Array.from({ length: 5 }, () => grant(admin.subject)),
      );
      assert.equal(outcomes.filter((o) => o.kind === "granted").length, 1);
      assert.equal(
        outcomes.filter((o) => o.kind === "already-granted").length,
        4,
      );
      assert.equal(await db.superAdminGrant.count(), 1);
    });

    it("state changing during confirmation is re-checked inside the transaction", async () => {
      const admin = await account();
      const outcome = await grant(admin.subject, "bootstrap", async () => {
        await db.externalIdentity.update({
          where: {
            issuer_subject: { issuer: ADMIN_ISSUER, subject: admin.subject },
          },
          data: { status: ExternalIdentityStatus.BANNED, banned: true },
        });
        return true;
      });
      assert.deepEqual(outcome, { kind: "refused", reason: "IDENTITY_BANNED" });
      assert.equal(await db.superAdminGrant.count(), 0);
    });

    it("PostgreSQL allows only one bootstrap grant, whatever the code does", async () => {
      const a = await account();
      const b = await account();
      await db.superAdminGrant.create({
        data: { userId: a.userId, bootstrapSlot: true },
      });
      await assert.rejects(
        db.superAdminGrant.create({
          data: { userId: b.userId, bootstrapSlot: true },
        }),
      );
      await assert.rejects(
        db.$executeRawUnsafe(
          `INSERT INTO super_admin_grants (id, user_id, bootstrap_slot) VALUES (uuidv7(), '${b.userId}', FALSE)`,
        ),
        "FALSE is not a valid bootstrap marker",
      );
    });

    it("a SUPER_ADMIN whose Clerk account is later banned or the user suspended has no permissions", async () => {
      const admin = await account();
      await grant(admin.subject);
      await db.user.update({
        where: { id: admin.userId },
        data: { status: UserStatus.SUSPENDED },
      });
      const principal = await resolvePrincipal(db, {
        issuer: ADMIN_ISSUER,
        subject: admin.subject,
      });
      assert.equal(principal.accountStatus, "SUSPENDED");
      assert.equal(principal.permissions.size, 0);
    });
  },
);
