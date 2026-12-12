import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { requiredSeconds, visitorId } from "./engagement";

describe("anonymous engagement", () => {
  it("keeps one identifier per day and replaces it the next", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    let made = 0;
    const create = () => `id-${(made += 1)}`;
    assert.equal(visitorId(storage, "2026-01-01", create), "id-1");
    assert.equal(visitorId(storage, "2026-01-01", create), "id-1");
    assert.equal(visitorId(storage, "2026-01-02", create), "id-2");
    assert.equal(store.size, 1);
  });

  it("asks for meaningful time before counting a read", () => {
    assert.equal(requiredSeconds(1), 24);
    assert.equal(requiredSeconds(0), 20);
    assert.equal(requiredSeconds(10), 240);
  });
});
