import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { looksSecret, supabasePublicConfig } from "./supabase-config";

const jwt = (role: string) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.sig`;

describe("browser Supabase configuration", () => {
  it("accepts a publishable key and the legacy anon key", () => {
    for (const key of ["sb_publishable_abc123", jwt("anon")]) {
      assert.deepEqual(supabasePublicConfig("https://x.supabase.co", key), {
        url: "https://x.supabase.co",
        key,
      });
    }
  });

  it("refuses to use a secret or service-role key in the browser", () => {
    assert.equal(looksSecret("sb_secret_abc"), true);
    assert.equal(looksSecret(jwt("service_role")), true);
    assert.equal(
      supabasePublicConfig("https://x.supabase.co", "sb_secret_abc"),
      null,
    );
    assert.equal(
      supabasePublicConfig("https://x.supabase.co", jwt("service_role")),
      null,
    );
  });

  it("reduces a pasted URL to the project origin (REST endpoint, slashes, spaces)", () => {
    for (const url of [
      "https://x.supabase.co/",
      "https://x.supabase.co//",
      " https://x.supabase.co ",
      "https://x.supabase.co/rest/v1/",
      "https://x.supabase.co/storage/v1?x=1#y",
    ]) {
      assert.equal(
        supabasePublicConfig(url, "sb_publishable_a")?.url,
        "https://x.supabase.co",
      );
    }
  });

  it("refuses non-https and unparseable URLs", () => {
    assert.equal(
      supabasePublicConfig("http://x.supabase.co", "sb_publishable_a"),
      null,
    );
    assert.equal(supabasePublicConfig("not a url", "sb_publishable_a"), null);
  });

  it("is not configured when anything is missing", () => {
    assert.equal(supabasePublicConfig(undefined, "sb_publishable_a"), null);
    assert.equal(supabasePublicConfig("https://x.supabase.co", ""), null);
  });
});
