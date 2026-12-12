import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Writable } from "node:stream";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import { createLogger } from "./logger.js";

type Record_ = {
  msg?: string;
  req?: {
    url: string;
    headers: Record<string, string>;
    remoteAddress?: string;
    query?: unknown;
    params?: unknown;
  };
};

describe("request logging", { skip: databaseSkip }, () => {
  let h: Harness;
  before(async () => {
    h = await createHarness();
  });
  after(async () => {
    await h.close();
  });

  const records = (path: string): Record_[] =>
    h
      .logs()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record_)
      .filter((record) => record.req?.url === path);

  it("logs the path, never the query string", async () => {
    const member = await h.member("Ruth");
    const token = h.memberToken(member);
    await h.request(
      "GET",
      "/v1/public/notes?q=private-struggle&tag=private-tag",
      token,
    );
    await h.request("GET", "/v1/content/messages?q=visitor-search", null);
    // Refused and failing requests are logged too.
    await h.request("GET", "/v1/public/notes?q=refused-search", null);
    await h.request("GET", "/v1/content/nothing?q=unknown-search", null);
    const logs = h.logs();
    for (const secret of [
      "private-struggle",
      "private-tag",
      "visitor-search",
      "refused-search",
      "unknown-search",
    ]) {
      assert.ok(!logs.includes(secret), `${secret} was logged`);
    }
    const [record] = records("/v1/public/notes");
    assert.ok(record?.req);
    assert.equal(record.req.query, undefined);
    assert.equal(record.req.params, undefined);
    assert.equal(record.req.headers["authorization"], "[redacted]");
    assert.ok(!logs.includes(token));
    assert.ok(record.req.remoteAddress, "ordinary requests keep the address");
  });

  it("records no address or user agent for engagement", async () => {
    // The sermon does not exist: refusals must be as anonymous as successes.
    for (const path of [
      "/v1/content/messages/any-sermon/engagement",
      "/v1/content/messages/any-sermon/ENGAGEMENT/",
    ]) {
      await h.request("POST", `${path}?x=1`, null, { kind: "VIEW" });
      const [record] = records(path);
      assert.ok(record?.req, path);
      assert.equal(record.req.remoteAddress, undefined);
      assert.equal(record.req.headers["user-agent"], undefined);
    }
  });
});

describe("error logging", () => {
  it("drops database messages and attached request data", () => {
    const lines: string[] = [];
    const logger = createLogger(
      { NODE_ENV: "test", LOG_LEVEL: "info" },
      new Writable({
        write: (chunk: Buffer, _encoding, done) => {
          lines.push(chunk.toString());
          done();
        },
      }),
    );
    class PrismaClientValidationError extends Error {
      override name = "PrismaClientValidationError";
    }
    const database = new PrismaClientValidationError(
      'Invalid invocation: { body: "my private note" }',
    );
    const parser = Object.assign(new SyntaxError("Unexpected token"), {
      body: "another private note",
    });
    logger.error({ err: database }, "failed");
    logger.error({ err: parser }, "failed");
    const out = lines.join("");
    assert.ok(!out.includes("private note"), out);
    assert.ok(out.includes("PrismaClientValidationError"));
    assert.ok(out.includes("log-serializers.test"), "keeps stack frames");
    assert.ok(out.includes("Unexpected token"));
  });
});
