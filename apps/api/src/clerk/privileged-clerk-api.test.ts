/**
 * The privileged Clerk adapter with the REAL @clerk/backend client against a
 * local stand-in for Clerk's Backend API (no real Clerk is contacted).
 */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createClerkClient } from "@clerk/backend";
import {
  createPrivilegedClerkApi,
  invitationRedirectUrl,
  privilegedClerkConfig,
  readInvitationRef,
} from "./privileged-clerk-api.js";

const ADMIN_SECRET = "sk_test_ADMINadapterSecretDoNotUse";
const REF = "0193b0a1-7c3e-7d2a-9b1e-123456789abc";
const TICKET_URL =
  "https://accounts.example/sign-up?__clerk_ticket=SECRET_TICKET";

interface Recorded {
  method: string;
  path: string;
  authorization: string | undefined;
  body: Record<string, unknown> | undefined;
}

const invitationJson = (status: string) => ({
  object: "invitation",
  id: "inv_123",
  email_address: "pastor@example.com",
  public_metadata: { invitationRef: REF },
  status,
  url: TICKET_URL,
  revoked: status === "revoked",
  created_at: Date.now(),
  updated_at: Date.now(),
});

describe("privileged Clerk adapter (real SDK, local stand-in)", () => {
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
        if (url.pathname === "/v1/invitations" && req.method === "POST") {
          res.end(JSON.stringify(invitationJson("pending")));
        } else if (url.pathname === "/v1/invitations") {
          res.end(
            JSON.stringify({
              data: [invitationJson("accepted")],
              total_count: 1,
            }),
          );
        } else if (url.pathname === "/v1/invitations/inv_123/revoke") {
          res.end(JSON.stringify(invitationJson("revoked")));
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

  it("uses only the privileged key; sends redirect and an opaque reference; never returns ticket links", async () => {
    const api = createPrivilegedClerkApi(
      privilegedClerkConfig(ADMIN_SECRET),
      (options) => createClerkClient({ ...options, apiUrl }),
    );
    const created = await api.createInvitation({
      email: "pastor@example.com",
      redirectUrl: invitationRedirectUrl("http://localhost:3001"),
      invitationRef: REF,
      expiresInDays: 7,
    });
    assert.deepEqual(created, { id: "inv_123" });

    const listed = await api.listInvitations({
      status: "accepted",
      query: "pastor@example.com",
    });
    assert.deepEqual(listed, [
      {
        id: "inv_123",
        emailAddress: "pastor@example.com",
        status: "accepted",
        invitationRef: REF,
      },
    ]);
    assert.ok(!JSON.stringify(listed).includes("SECRET_TICKET"));
    await api.revokeInvitation("inv_123");

    for (const r of requests)
      assert.equal(r.authorization, `Bearer ${ADMIN_SECRET}`);
    const create = requests.find(
      (r) => r.method === "POST" && r.path === "/v1/invitations",
    );
    assert.deepEqual(
      {
        email: create?.body?.["email_address"],
        redirect: create?.body?.["redirect_url"],
        metadata: create?.body?.["public_metadata"],
        ignoreExisting: create?.body?.["ignore_existing"],
        expires: create?.body?.["expires_in_days"],
      },
      {
        email: "pastor@example.com",
        redirect: "http://localhost:3001/accept-invitation",
        metadata: { invitationRef: REF },
        ignoreExisting: false,
        expires: 7,
      },
    );
    assert.ok(
      requests.some(
        (r) =>
          r.method === "POST" && r.path === "/v1/invitations/inv_123/revoke",
      ),
    );
  });

  it("reads only a well-formed reference from metadata", () => {
    assert.equal(readInvitationRef({ invitationRef: REF }), REF);
    for (const metadata of [
      null,
      undefined,
      {},
      { invitationRef: "drop table" },
      { invitationRef: 42 },
      "x",
    ]) {
      assert.equal(readInvitationRef(metadata), undefined);
    }
  });
});
