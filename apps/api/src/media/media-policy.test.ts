import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IMAGES } from "../test-support/fake-storage.js";
import { sniffImage } from "./image-header.js";
import { validateIntent } from "./policy.js";

describe("image header sniffing", () => {
  it("recognises JPEG, PNG and WebP and reads dimensions where the header holds them", () => {
    assert.deepEqual(sniffImage(IMAGES.jpeg()), {
      mimeType: "image/jpeg",
      width: null,
      height: null,
    });
    assert.deepEqual(sniffImage(IMAGES.png(640, 360)), {
      mimeType: "image/png",
      width: 640,
      height: 360,
    });
    assert.deepEqual(sniffImage(IMAGES.webp()), {
      mimeType: "image/webp",
      width: 100,
      height: 50,
    });
  });

  it("rejects scripts, SVG, GIF, truncated and empty files", () => {
    assert.equal(sniffImage(IMAGES.script()), null);
    assert.equal(sniffImage(new TextEncoder().encode("<svg xmlns=...")), null);
    assert.equal(sniffImage(new TextEncoder().encode("GIF89a......")), null);
    assert.equal(sniffImage(IMAGES.png().slice(0, 10)), null);
    assert.equal(sniffImage(new Uint8Array(0)), null);
  });
});

describe("upload intent validation", () => {
  const ok = { contentType: "image/png", fileName: "Cover.PNG", size: 1000 };

  it("accepts the three allowed types with matching extensions", () => {
    assert.equal(validateIntent(ok).ok, true);
    assert.equal(
      validateIntent({ contentType: "image/jpeg", fileName: "a.jpeg", size: 1 })
        .ok,
      true,
    );
    assert.equal(
      validateIntent({ contentType: "image/webp", fileName: "a.webp", size: 1 })
        .ok,
      true,
    );
  });

  it("rejects everything else before any authorization", () => {
    const bad: Record<string, unknown>[] = [
      { ...ok, contentType: "image/svg+xml", fileName: "a.svg" },
      { ...ok, contentType: "text/html" },
      { ...ok, contentType: 5 },
      { ...ok, fileName: "a.jpg" },
      { ...ok, fileName: "noextension" },
      { ...ok, fileName: "" },
      { ...ok, fileName: "a\u0000.png" },
      { ...ok, size: 0 },
      { ...ok, size: -1 },
      { ...ok, size: 1.5 },
      { ...ok, size: 5 * 1024 * 1024 + 1 },
      { ...ok, size: "100" },
    ];
    for (const input of bad) {
      assert.equal(
        validateIntent(input as typeof ok).ok,
        false,
        JSON.stringify(input),
      );
    }
  });
});
