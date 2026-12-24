/**
 * The Pastor office against REAL PostgreSQL, in a throwaway schema with all
 * migrations applied (development data is never touched). Skipped without
 * DATABASE_URL.
 */
import { webhookAudit } from "../audit/audit.js";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  ExternalIdentityStatus,
  IdentityDomain,
  PastorAppointmentStatus,
  UserStatus,
  type DatabaseClient,
} from "@repo/db";
import {
  createIsolatedDatabase,
  type IsolatedDatabase,
} from "../test-support/isolated-database.js";
import {
  appointPastor,
  endActivePastorAppointment,
  findActiveAppointment,
  PastorAppointmentError,
} from "./pastor-appointments.js";

const databaseUrl = process.env["DATABASE_URL"];
const skip =
  databaseUrl === undefined || databaseUrl === ""
    ? "DATABASE_URL not set"
    : false;

let isolated: IsolatedDatabase;
let db: DatabaseClient;

async function makeUser(
  options: {
    domain?: IdentityDomain;
    identityStatus?: ExternalIdentityStatus;
    userStatus?: UserStatus;
  } = {},
): Promise<string> {
  const domain = options.domain ?? IdentityDomain.ADMIN;
  const user = await db.user.create({
    data: {
      domain,
      firstName: "Test",
      status: options.userStatus ?? UserStatus.ACTIVE,
    },
  });
  await db.externalIdentity.create({
    data: {
      domain,
      issuer:
        domain === IdentityDomain.ADMIN
          ? "https://admin.test"
          : "https://public.test",
      subject: `user_${randomBytes(8).toString("hex")}`,
      userId: user.id,
      status: options.identityStatus ?? ExternalIdentityStatus.ACTIVE,
      banned: options.identityStatus === ExternalIdentityStatus.BANNED,
      lastEventAt: new Date(),
    },
  });
  return user.id;
}

const rejectsWith = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof PastorAppointmentError, String(error));
    assert.equal(error.code, code);
    return true;
  });

describe(
  "Pastor appointments (real PostgreSQL, isolated schema)",
  { skip },
  () => {
    before(async () => {
      isolated = await createIsolatedDatabase(databaseUrl ?? "");
      db = isolated.db;
    });
    after(async () => {
      await isolated.drop();
    });
    beforeEach(async () => {
      await db.pastorAppointment.deleteMany();
    });

    it("appoints an eligible privileged user", async () => {
      const userId = await makeUser();
      const { appointmentId } = await appointPastor(db, {
        audit: webhookAudit,
        userId,
      });
      const active = await findActiveAppointment(db);
      assert.equal(active?.id, appointmentId);
      assert.equal(active?.userId, userId);
      assert.equal(active?.status, PastorAppointmentStatus.ACTIVE);
      assert.ok(active?.activatedAt instanceof Date);
    });

    it("allows only one active Pastor; a second appointment needs an explicit replacement", async () => {
      const first = await makeUser();
      const second = await makeUser();
      await appointPastor(db, { audit: webhookAudit, userId: first });
      await rejectsWith(
        appointPastor(db, { audit: webhookAudit, userId: second }),
        "ACTIVE_PASTOR_EXISTS",
      );
      await rejectsWith(
        appointPastor(db, { audit: webhookAudit, userId: first }),
        "ALREADY_PASTOR",
      );

      const { replacedAppointmentId } = await appointPastor(db, {
        audit: webhookAudit,
        userId: second,
        replaceActive: true,
      });
      const history = await db.pastorAppointment.findMany({
        orderBy: { createdAt: "asc" },
      });
      assert.deepEqual(
        history.map((a) => [a.userId, a.status, a.endReason]),
        [
          [first, "ENDED", "REPLACED"],
          [second, "ACTIVE", null],
        ],
      );
      assert.equal(history[1]?.replacesAppointmentId, replacedAppointmentId);
    });

    it("concurrent appointment attempts produce exactly one active Pastor", async () => {
      const candidates = await Promise.all(
        Array.from({ length: 8 }, () => makeUser()),
      );
      const results = await Promise.allSettled(
        candidates.map((userId) =>
          appointPastor(db, { audit: webhookAudit, userId }),
        ),
      );
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      for (const r of results.filter((x) => x.status === "rejected")) {
        assert.equal(
          (r.reason as PastorAppointmentError).code,
          "ACTIVE_PASTOR_EXISTS",
        );
      }
      assert.equal(
        await db.pastorAppointment.count({ where: { status: "ACTIVE" } }),
        1,
      );
    });

    it("ending an appointment keeps it as history and frees the office", async () => {
      const userId = await makeUser();
      const { appointmentId } = await appointPastor(db, {
        audit: webhookAudit,
        userId,
      });
      await endActivePastorAppointment(db, { audit: webhookAudit });
      const ended = await db.pastorAppointment.findUnique({
        where: { id: appointmentId },
      });
      assert.equal(ended?.status, "ENDED");
      assert.equal(ended?.officeSlot, null);
      assert.equal(ended?.endReason, "ENDED_BY_ADMINISTRATOR");
      assert.equal(ended?.userId, userId, "former Pastor stays attributed");
      assert.equal(await findActiveAppointment(db), null);
      await rejectsWith(
        endActivePastorAppointment(db, { audit: webhookAudit }),
        "NOT_ACTIVE",
      );
    });

    it("refuses public members, deactivated users, banned and deleted Clerk accounts", async () => {
      for (const userId of [
        await makeUser({ domain: IdentityDomain.PUBLIC }),
        await makeUser({ userStatus: UserStatus.DEACTIVATED }),
        await makeUser({ identityStatus: ExternalIdentityStatus.BANNED }),
        await makeUser({ identityStatus: ExternalIdentityStatus.DELETED }),
      ]) {
        await rejectsWith(
          appointPastor(db, { audit: webhookAudit, userId }),
          "USER_NOT_ELIGIBLE",
        );
      }
    });

    it("PostgreSQL itself rejects a second ACTIVE appointment and inconsistent rows", async () => {
      const a = await makeUser();
      const b = await makeUser();
      await appointPastor(db, { audit: webhookAudit, userId: a });
      // Bypassing the service entirely:
      await assert.rejects(
        db.pastorAppointment.create({
          data: {
            status: "ACTIVE",
            officeSlot: "ACTIVE",
            userId: b,
            activatedAt: new Date(),
          },
        }),
        /Unique constraint/i,
      );
      await assert.rejects(
        db.pastorAppointment.create({
          data: {
            status: "ACTIVE",
            officeSlot: null,
            userId: b,
            activatedAt: new Date(),
          },
        }),
        /office_slot_check|check constraint/i,
        "ACTIVE without the slot would dodge the unique index",
      );
      await assert.rejects(
        db.pastorAppointment.create({
          data: { status: "ENDED", officeSlot: null },
        }),
        /user_check|check constraint/i,
        "history always names the Pastor",
      );
    });
  },
);
