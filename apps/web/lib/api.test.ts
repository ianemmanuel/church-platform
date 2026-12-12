import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { ApiRequestError, apiGet, apiGetPublic, apiSend } from "./api";
import { memberMessage } from "./member-messages";

process.env["NEXT_PUBLIC_API_URL"] = "http://api.test/";
const realFetch = globalThis.fetch;
const calls: { url: string; init: RequestInit }[] = [];

function reply(status: number, body: unknown): void {
  globalThis.fetch = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as typeof fetch;
}

describe("API helper", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
    calls.length = 0;
  });

  it("sends the token as a bearer header only, and never caches", async () => {
    reply(200, { ok: true });
    await apiSend("PUT", "/v1/public/x", "token-1", { a: 1 });
    const [{ url, init } = assert.fail()] = calls;
    assert.equal(url, "http://api.test/v1/public/x");
    assert.equal(
      (init.headers as Record<string, string>)["Authorization"],
      "Bearer token-1",
    );
    assert.equal(init.cache, "no-store");
    assert.equal(init.body, '{"a":1}');
  });

  it("does not call the API without a session", async () => {
    reply(200, {});
    await assert.rejects(apiGet("/v1/public/x", null), ApiRequestError);
    assert.equal(calls.length, 0);
  });

  it("reads public content without credentials", async () => {
    reply(200, { items: [] });
    await apiGetPublic("/v1/content/messages/a/comments");
    assert.ok(!JSON.stringify(calls[0]?.init.headers).includes("Bearer"));
  });

  it("turns refusals into codes and readable text", async () => {
    reply(403, { error: { code: "NOT_SYNCED", message: "internal" } });
    await assert.rejects(apiGet("/v1/public/x", "t"), (error: unknown) => {
      assert.ok(error instanceof ApiRequestError);
      assert.equal(error.code, "NOT_SYNCED");
      assert.match(memberMessage(error.code, error), /being set up/);
      return true;
    });
    assert.equal(
      memberMessage("SOMETHING_ELSE", new Error("secret detail")),
      "Something went wrong. Please try again.",
    );
  });
});
