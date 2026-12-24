/**
 * TEST-ONLY: the real Express app on an isolated PostgreSQL schema, with
 * locally minted tokens for both Clerk instances and the helpers the Phase 5
 * suites share.
 */
import { webhookAudit } from "../audit/audit.js";
import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { IdentityDomain, type DatabaseClient } from "@repo/db";
import { createApp } from "../app.js";
import { createClerkSessionVerifier } from "../auth/clerk-verifier.js";
import { createClerkIdentitySync } from "../identity-sync/clerk-identity-sync.js";
import { createLogger } from "../infrastructure/logger.js";
import { appointPastor } from "../pastor/pastor-appointments.js";
import { generousRateLimits } from "./app-fixtures.js";
import { createFakeClerkInstance, mintToken } from "./clerk-fixtures.js";
import { createIsolatedDatabase } from "./isolated-database.js";
import { createTestAccount, type TestAccount } from "./privileged-accounts.js";
import { createWebhookSecret } from "./webhook-fixtures.js";

const databaseUrl = process.env["DATABASE_URL"];
export const databaseSkip =
  databaseUrl === undefined || databaseUrl === ""
    ? "DATABASE_URL not set"
    : false;

const ADMIN_ORIGIN = "http://localhost:3001";
const WEB_ORIGIN = "http://localhost:3000";

export interface Reply<T = Record<string, unknown>> {
  status: number;
  body: T;
  code: string | undefined;
  headers: Headers;
}

type MemberOptions = Partial<
  Pick<Parameters<typeof createTestAccount>[1], "userStatus" | "identityStatus">
>;

export interface Harness {
  db: DatabaseClient;
  /** The suite's throwaway schema, for raw SQL. */
  schema: string;
  adminIssuer: string;
  publicIssuer: string;
  /** Everything the application logged, for "never logged" assertions. */
  logs(): string;
  request<T = Record<string, unknown>>(
    method: string,
    path: string,
    token: string | null,
    body?: unknown,
  ): Promise<Reply<T>>;
  adminToken(who: { subject: string }): string;
  memberToken(who: { subject: string }): string;
  member(name: string, options?: MemberOptions): Promise<TestAccount>;
  account(name: string): Promise<TestAccount>;
  superAdmin(): Promise<TestAccount>;
  /** An active Pastor holding exactly these permissions. */
  pastor(permissions: readonly string[]): Promise<TestAccount>;
  contributor(permissions?: readonly string[]): Promise<TestAccount>;
  /** Applies a `user.deleted` webhook, as Clerk would deliver it. */
  deleteMember(who: { subject: string }): Promise<void>;
  close(): Promise<void>;
}

export async function createHarness(
  limits: Partial<typeof generousRateLimits> = {},
): Promise<Harness> {
  const adminInstance = createFakeClerkInstance("admin");
  const publicInstance = createFakeClerkInstance("public");
  const chunks: string[] = [];
  const logger = createLogger(
    { NODE_ENV: "test", LOG_LEVEL: "debug" },
    new Writable({
      write: (chunk: Buffer, _encoding, done) => {
        chunks.push(chunk.toString());
        done();
      },
    }),
  );
  const isolated = await createIsolatedDatabase(databaseUrl as string);
  const { db } = isolated;
  const identitySync = createClerkIdentitySync(db);
  const verifier = (
    domain: "public" | "privileged",
    instance: ReturnType<typeof createFakeClerkInstance>,
    origin: string,
  ) =>
    createClerkSessionVerifier({
      domain,
      issuer: instance.issuer,
      jwtKey: instance.jwtKey,
      secretKey: undefined,
      authorizedParties: [origin],
    });
  const app = createApp({
    logger,
    db,
    publicVerifier: verifier("public", publicInstance, WEB_ORIGIN),
    privilegedVerifier: verifier("privileged", adminInstance, ADMIN_ORIGIN),
    corsAllowedOrigins: [WEB_ORIGIN],
    trustProxy: false,
    rateLimits: { ...generousRateLimits, ...limits },
    webhooks: {
      public: {
        issuer: publicInstance.issuer,
        signingSecret: createWebhookSecret(),
      },
      privileged: {
        issuer: adminInstance.issuer,
        signingSecret: createWebhookSecret(),
      },
    },
    identitySync,
  });
  const server: Server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const account = (name: string) =>
    createTestAccount(db, { issuer: adminInstance.issuer, name });

  return {
    db,
    schema: isolated.schema,
    adminIssuer: adminInstance.issuer,
    publicIssuer: publicInstance.issuer,
    logs: () => chunks.join(""),
    async request<T>(
      method: string,
      path: string,
      token: string | null,
      body?: unknown,
    ) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const parsed = (await response.json()) as T;
      return {
        status: response.status,
        body: parsed,
        code: (parsed as { error?: { code?: string } }).error?.code,
        headers: response.headers,
      };
    },
    adminToken: (who) =>
      mintToken(adminInstance, ADMIN_ORIGIN, { claims: { sub: who.subject } }),
    memberToken: (who) =>
      mintToken(publicInstance, WEB_ORIGIN, { claims: { sub: who.subject } }),
    member: (name, options = {}) =>
      createTestAccount(db, {
        issuer: publicInstance.issuer,
        domain: IdentityDomain.PUBLIC,
        name,
        ...options,
      }),
    account,
    async superAdmin() {
      const a = await account("Owner");
      await db.superAdminGrant.create({ data: { userId: a.userId } });
      return a;
    },
    async pastor(permissions) {
      const a = await account("Pastor");
      const { appointmentId } = await appointPastor(db, {
        audit: webhookAudit,
        userId: a.userId,
        replaceActive: true,
      });
      await db.permissionAssignment.createMany({
        data: permissions.map((permission) => ({
          permission,
          pastorAppointmentId: appointmentId,
        })),
      });
      return a;
    },
    async contributor(permissions = ["content.submit", "content.edit_own"]) {
      const a = await account("Contributor");
      const membership = await db.contributorMembership.create({
        data: { userId: a.userId, currentUserId: a.userId },
      });
      await db.permissionAssignment.createMany({
        data: permissions.map((permission) => ({
          permission,
          contributorMembershipId: membership.id,
        })),
      });
      return a;
    },
    async deleteMember(who) {
      await identitySync.process({
        domain: "public",
        issuer: publicInstance.issuer,
        svixId: `msg_${randomBytes(8).toString("hex")}`,
        event: {
          type: "user.deleted",
          occurredAt: new Date(),
          subject: who.subject,
        },
      });
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await isolated.drop();
    },
  };
}
