import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  StorageUnavailableError,
  type ObjectStorage,
} from "./object-storage.js";
import {
  createObjectStorage,
  type FileApiLike,
  type StorageClientLike,
} from "./supabase-storage.js";

const ORIGIN = "https://proj.supabase.co";

function setup(overrides: Partial<FileApiLike> = {}) {
  const calls: { method: string; args: unknown[] }[] = [];
  const record =
    <T>(method: string, value: T) =>
    (...args: unknown[]) => {
      calls.push({ method, args });
      return value;
    };
  const files: FileApiLike = {
    createSignedUploadUrl: (...a) =>
      record(
        "createSignedUploadUrl",
        Promise.resolve({
          data: { token: "tok", path: String(a[0]) },
          error: null,
        }),
      )(...a),
    exists: () => Promise.resolve({ data: true, error: null }),
    info: () =>
      Promise.resolve({
        data: { size: 10, contentType: "image/png" },
        error: null,
      }),
    createSignedUrl: () =>
      Promise.resolve({
        data: { signedUrl: `${ORIGIN}/object/sign/b/p?token=x` },
        error: null,
      }),
    createSignedUrls: (paths) =>
      Promise.resolve({
        data: paths.map((p) => ({
          path: p,
          signedUrl: `${ORIGIN}/s/${p}`,
          error: null,
        })),
        error: null,
      }),
    remove: (...a) =>
      record("remove", Promise.resolve({ data: [], error: null }))(...a),
    ...overrides,
  };
  const buckets: string[] = [];
  let bucketExists = false;
  const client: StorageClientLike = {
    from: () => files,
    getBucket: () =>
      Promise.resolve(
        bucketExists
          ? { data: {}, error: null }
          : { data: null, error: { message: "nf", status: 404 } },
      ),
    createBucket: (id, o) => {
      buckets.push(`create:${id}:${String(o.public)}:${o.fileSizeLimit}`);
      return Promise.resolve({ data: {}, error: null });
    },
    updateBucket: (id, o) => {
      buckets.push(`update:${id}:${String(o.public)}:${o.fileSizeLimit}`);
      return Promise.resolve({ data: {}, error: null });
    },
  };
  const make = (fetchImpl?: typeof fetch): ObjectStorage =>
    createObjectStorage(client, {
      bucket: "b",
      origin: ORIGIN,
      ...(fetchImpl === undefined ? {} : { fetchImpl }),
    });
  return {
    calls,
    buckets,
    make,
    setBucketExists: () => {
      bucketExists = true;
    },
  };
}

describe("Supabase storage adapter", () => {
  it("authorizes one exact path and never asks for upsert", async () => {
    const s = setup();
    const signed = await s.make().createSignedUpload("b", "covers/x.png");
    assert.deepEqual(signed, { token: "tok", path: "covers/x.png" });
    assert.deepEqual(
      s.calls[0]?.args,
      ["covers/x.png"],
      "no options, no upsert",
    );
  });

  it("maps a missing object to null and provider failures to errors", async () => {
    const missing = setup({
      exists: () => Promise.resolve({ data: false, error: null }),
    });
    assert.equal(await missing.make().getObjectInfo("b", "p"), null);
    const broken = setup({ exists: () => Promise.reject(new Error("net")) });
    await assert.rejects(
      broken.make().getObjectInfo("b", "p"),
      StorageUnavailableError,
    );
  });

  it("reads only the first bytes of the object, even if the server ignores Range", async () => {
    const s = setup();
    const big = new Uint8Array(1_000_000).fill(7);
    let requested: Headers | undefined;
    const fetchImpl = ((_url: URL, init?: RequestInit) => {
      requested = new Headers(init?.headers);
      return Promise.resolve(new Response(big, { status: 200 }));
    }) as unknown as typeof fetch;
    const header = await s.make(fetchImpl).readHeader("b", "p", 64);
    assert.equal(header?.length, 64);
    assert.equal(requested?.get("range"), "bytes=0-63");
  });

  it("refuses to fetch from any other origin", async () => {
    const s = setup({
      createSignedUrl: () =>
        Promise.resolve({
          data: { signedUrl: "https://evil.example/x" },
          error: null,
        }),
    });
    const fetchImpl = (() => {
      throw new Error("must not fetch");
    }) as unknown as typeof fetch;
    await assert.rejects(
      s.make(fetchImpl).readHeader("b", "p", 64),
      StorageUnavailableError,
    );
  });

  it("surfaces removal failures and never leaks provider messages", async () => {
    const s = setup({
      remove: () =>
        Promise.resolve({
          data: null,
          error: { message: "secret https://x?token=abc", status: 500 },
        }),
    });
    await assert.rejects(s.make().remove("b", ["p"]), (e: Error) => {
      assert.ok(e instanceof StorageUnavailableError);
      assert.doesNotMatch(e.message, /token|secret|http/);
      return true;
    });
  });

  it("returns signed read URLs keyed by path", async () => {
    const s = setup();
    const urls = await s.make().createSignedReadUrls("b", ["a", "c"], 600);
    assert.equal(urls.get("a"), `${ORIGIN}/s/a`);
    assert.equal(urls.size, 2);
  });

  it("creates a missing bucket private, and aligns an existing one", async () => {
    const s = setup();
    assert.equal(
      await s.make().ensureBucket("b", {
        public: false,
        fileSizeLimit: 5,
        allowedMimeTypes: ["image/png"],
      }),
      "created",
    );
    s.setBucketExists();
    assert.equal(
      await s.make().ensureBucket("b", {
        public: false,
        fileSizeLimit: 5,
        allowedMimeTypes: ["image/png"],
      }),
      "updated",
    );
    assert.deepEqual(s.buckets, ["create:b:false:5", "update:b:false:5"]);
  });
});
