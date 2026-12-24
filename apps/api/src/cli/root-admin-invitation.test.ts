/**
 * Root administrator invitation CLI. Clerk is never contacted: most tests use
 * an in-memory fake of the four operations; the SDK-binding tests run the real
 * @clerk/backend client against a local stand-in for Clerk's Backend API.
 */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createClerkClient } from "@clerk/backend";
import { ClerkAPIResponseError } from "@clerk/backend/errors";
import {
  createPrivilegedClerkApi,
  normalizeEmail,
  type CreateClerkInvitationParams,
  type PrivilegedClerkApi,
} from "../clerk/privileged-clerk-api.js";
import {
  EXIT_CODES,
  inviteRootAdministrator,
  resolvePrivilegedClerkConfig,
  type RootInvitationConfig,
} from "./root-admin-invitation.js";

const PUBLIC_SECRET = "sk_test_PUBLICcliSecretDoNotUse111";
const ADMIN_SECRET = "sk_test_ADMINcliSecretDoNotUse222";
const config: RootInvitationConfig = {
  secretKey: ADMIN_SECRET,
  mode: "test",
  adminAppOrigin: "http://localhost:3001",
};

const completeEnv: NodeJS.ProcessEnv = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  CLERK_PUBLIC_ISSUER: "https://public-instance.clerk.accounts.dev",
  CLERK_PUBLIC_SECRET_KEY: PUBLIC_SECRET,
  CLERK_PUBLIC_AUTHORIZED_PARTIES: "http://localhost:3000",
  CLERK_ADMIN_ISSUER: "https://admin-instance.clerk.accounts.dev",
  CLERK_ADMIN_SECRET_KEY: ADMIN_SECRET,
  CLERK_ADMIN_AUTHORIZED_PARTIES: "http://localhost:3001",
};

interface FakeState {
  users: string[];
  pending: string[];
  fail?: Error;
  failCreate?: Error;
}

function fakeClerk(state: FakeState) {
  const created: string[] = [];
  const sent: CreateClerkInvitationParams[] = [];
  const check = () =>
    state.fail === undefined ? Promise.resolve() : Promise.reject(state.fail);
  const api: PrivilegedClerkApi = {
    countUsers: () => check().then(() => state.users.length),
    countUsersWithEmail: (email) =>
      check().then(() => state.users.filter((u) => u === email).length),
    listInvitations: () =>
      check().then(() =>
        state.pending.map((emailAddress, i) => ({
          id: `inv_${i}`,
          emailAddress,
          status: "pending" as const,
          invitationRef: undefined,
        })),
      ),
    createInvitation: (params: CreateClerkInvitationParams) => {
      if (state.failCreate !== undefined)
        return Promise.reject(state.failCreate);
      created.push(params.email);
      sent.push(params);
      return Promise.resolve({ id: "inv_new" });
    },
    revokeInvitation: () => Promise.reject(new Error("not used")),
  };
  return { api, created, sent };
}

function terminal(answers: string[]) {
  const lines: string[] = [];
  const queue = [...answers];
  return {
    lines,
    output: () => lines.join("\n"),
    io: {
      ask: (question: string) => {
        lines.push(question);
        return Promise.resolve(queue.shift() ?? "");
      },
      print: (line: string) => lines.push(line),
    },
  };
}

const apiError = (status: number, code: string) =>
  new ClerkAPIResponseError("request failed", {
    status,
    data: [
      { code, message: "secret detail", long_message: "secret long detail" },
    ],
  });

describe("root administrator invitation flow", () => {
  it("sends one invitation to the normalized address after an explicit yes", async () => {
    const { api, created, sent } = fakeClerk({ users: [], pending: [] });
    const t = terminal(["  Owner@Example.COM ", "yes"]);
    const outcome = await inviteRootAdministrator(api, config, t.io, () =>
      Promise.resolve(),
    );
    assert.equal(outcome, "invited");
    assert.equal(EXIT_CODES[outcome], 0);
    assert.deepEqual(created, ["owner@example.com"]);
    assert.equal(
      sent[0]?.redirectUrl,
      "http://localhost:3001/accept-invitation",
    );
    assert.equal(
      sent[0]?.invitationRef,
      undefined,
      "no metadata for the root invite",
    );
    assert.match(t.output(), /PRIVILEGED/);
    assert.match(t.output(), /Invitation sent to owner@example\.com/);
    assert.ok(!t.output().includes(ADMIN_SECRET));
  });

  it("rejects invalid email addresses without contacting Clerk", async () => {
    for (const input of [
      "",
      "not-an-email",
      "a@b",
      "owner@example.com extra",
    ]) {
      const { api, created } = fakeClerk({
        users: [],
        pending: [],
        fail: new Error("must not be called"),
      });
      const outcome = await inviteRootAdministrator(
        api,
        config,
        terminal([input, "yes"]).io,
        () => Promise.resolve(),
      );
      assert.equal(outcome, "invalid-email", input);
      assert.equal(created.length, 0);
    }
  });

  it("sends nothing unless the operator types yes", async () => {
    for (const answer of ["", "no", "y", "YES please"]) {
      const { api, created } = fakeClerk({ users: [], pending: [] });
      const outcome = await inviteRootAdministrator(
        api,
        config,
        terminal(["owner@example.com", answer]).io,
        () => Promise.resolve(),
      );
      assert.equal(outcome, "cancelled", answer);
      assert.equal(EXIT_CODES[outcome], 1);
      assert.equal(created.length, 0);
    }
  });

  it("is idempotent for an existing account or a pending invitation to the same address", async () => {
    const registered = fakeClerk({ users: ["owner@example.com"], pending: [] });
    assert.equal(
      await inviteRootAdministrator(
        registered.api,
        config,
        terminal(["owner@example.com", "yes"]).io,
        () => Promise.resolve(),
      ),
      "already-registered",
    );
    const invited = fakeClerk({ users: [], pending: ["Owner@example.com"] });
    assert.equal(
      await inviteRootAdministrator(
        invited.api,
        config,
        terminal(["owner@example.com", "yes"]).io,
        () => Promise.resolve(),
      ),
      "already-invited",
    );
    assert.equal(registered.created.length + invited.created.length, 0);
  });

  it("refuses to invite anyone else once the privileged application has users or invitations", async () => {
    for (const state of [
      { users: ["first@example.com"], pending: [] },
      { users: [], pending: ["first@example.com"] },
    ]) {
      const { api, created } = fakeClerk(state);
      const t = terminal(["second@example.com", "yes"]);
      assert.equal(
        await inviteRootAdministrator(api, config, t.io, () =>
          Promise.resolve(),
        ),
        "not-first-administrator",
      );
      assert.equal(created.length, 0);
      assert.ok(
        !t.lines.some((l) => l.startsWith('Type "yes"')),
        "never reaches confirmation",
      );
    }
  });

  it("reports Clerk API failures by status and code only", async () => {
    const { api } = fakeClerk({
      users: [],
      pending: [],
      failCreate: apiError(422, "duplicate_record"),
    });
    const t = terminal(["owner@example.com", "yes"]);
    assert.equal(
      await inviteRootAdministrator(api, config, t.io, () => Promise.resolve()),
      "clerk-error",
    );
    assert.match(t.output(), /HTTP 422, codes: duplicate_record/);
    assert.ok(!t.output().includes("secret detail"));

    const unauthorized = fakeClerk({
      users: [],
      pending: [],
      fail: apiError(401, "authentication_invalid"),
    });
    const t2 = terminal(["owner@example.com"]);
    assert.equal(
      await inviteRootAdministrator(unauthorized.api, config, t2.io, () =>
        Promise.resolve(),
      ),
      "clerk-error",
    );
    assert.match(t2.output(), /CLERK_ADMIN_SECRET_KEY/);
    assert.equal(unauthorized.created.length, 0);
  });

  it("reports network failures without sending anything", async () => {
    const { api, created } = fakeClerk({
      users: [],
      pending: [],
      fail: new TypeError("fetch failed"),
    });
    const t = terminal(["owner@example.com", "yes"]);
    assert.equal(
      await inviteRootAdministrator(api, config, t.io, () => Promise.resolve()),
      "network-error",
    );
    assert.match(t.output(), /Could not reach Clerk \(TypeError\)/);
    assert.equal(created.length, 0);
  });
});

describe("configuration", () => {
  it("uses the privileged application's secret key, never the public one", () => {
    const resolved = resolvePrivilegedClerkConfig(completeEnv);
    assert.ok(resolved.ok);
    assert.equal(resolved.config.secretKey, ADMIN_SECRET);
    assert.equal(resolved.config.mode, "test");
  });

  it("fails without contacting Clerk when the privileged configuration is missing", () => {
    for (const env of [
      { ...completeEnv, CLERK_ADMIN_SECRET_KEY: "" },
      { ...completeEnv, CLERK_ADMIN_SECRET_KEY: PUBLIC_SECRET }, // same key as public
      { DATABASE_URL: "postgresql://u:p@localhost:5432/db" },
    ]) {
      const resolved = resolvePrivilegedClerkConfig(env);
      assert.equal(resolved.ok, false);
      if (!resolved.ok) {
        assert.match(resolved.problem, /CLERK_/);
        assert.ok(!resolved.problem.includes(PUBLIC_SECRET));
      }
    }
  });

  it("normalizes email addresses", () => {
    assert.equal(normalizeEmail(" Pastor@Church.ORG "), "pastor@church.org");
    assert.equal(normalizeEmail("nope"), undefined);
  });
});

describe("real Clerk SDK binding (local stand-in for the Backend API)", () => {
  interface Recorded {
    method: string;
    path: string;
    authorization: string | undefined;
    body: Record<string, unknown> | undefined;
  }
  const requests: Recorded[] = [];
  let server: Server;
  let apiUrl: string;

  const readBody = async (req: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString("utf8");
    return text === ""
      ? undefined
      : (JSON.parse(text) as Record<string, unknown>);
  };

  before(async () => {
    server = createServer((req, res) => {
      void readBody(req).then((body) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        requests.push({
          method: req.method ?? "",
          path: url.pathname,
          authorization: req.headers.authorization,
          body,
        });
        res.setHeader("content-type", "application/json");
        if (url.pathname === "/v1/users/count") {
          res.end(JSON.stringify({ object: "total_count", total_count: 0 }));
        } else if (url.pathname === "/v1/invitations" && req.method === "GET") {
          // paginated=true (as the SDK sends it) → { data, total_count }
          res.end(JSON.stringify({ data: [], total_count: 0 }));
        } else if (
          url.pathname === "/v1/invitations" &&
          req.method === "POST"
        ) {
          res.end(
            JSON.stringify({
              object: "invitation",
              id: "inv_local123",
              email_address: body?.["email_address"],
              public_metadata: {},
              status: "pending",
              url: "https://accounts.example/sign-up?__clerk_ticket=SECRET_TICKET_VALUE",
              revoked: false,
              created_at: Date.now(),
              updated_at: Date.now(),
            }),
          );
        } else {
          res.statusCode = 404;
          res.end(
            JSON.stringify({
              errors: [{ code: "resource_not_found", message: "nf" }],
            }),
          );
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("authenticates every call with the privileged key and sends no metadata or role", async () => {
    const resolved = resolvePrivilegedClerkConfig(completeEnv);
    assert.ok(resolved.ok);
    const api = createPrivilegedClerkApi(resolved.config, (options) =>
      createClerkClient({ ...options, apiUrl }),
    );
    const t = terminal(["owner@example.com", "yes"]);
    assert.equal(
      await inviteRootAdministrator(api, resolved.config, t.io, () =>
        Promise.resolve(),
      ),
      "invited",
    );

    assert.ok(requests.length >= 3);
    for (const request of requests) {
      assert.equal(request.authorization, `Bearer ${ADMIN_SECRET}`);
    }
    const creates = requests.filter((r) => r.method === "POST");
    assert.equal(creates.length, 1, "exactly one invitation, no other writes");
    assert.equal(creates[0]?.path, "/v1/invitations");
    assert.equal(creates[0]?.body?.["email_address"], "owner@example.com");
    assert.equal(creates[0]?.body?.["notify"], true);
    assert.equal(creates[0]?.body?.["ignore_existing"], false);
    assert.equal("public_metadata" in (creates[0]?.body ?? {}), false);
    assert.equal(
      creates[0]?.body?.["redirect_url"],
      "http://localhost:3001/accept-invitation",
      "invitees return to the admin app's acceptance page",
    );
    assert.equal(
      requests.some((r) => r.path.includes("metadata") || r.method === "PATCH"),
      false,
    );
    assert.ok(
      !t.output().includes("SECRET_TICKET_VALUE"),
      "invitation link never printed",
    );
    assert.ok(t.output().includes("inv_local123"));
  });
});
