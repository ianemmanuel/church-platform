import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALL_PERMISSIONS,
  ASSIGNABLE_POOLS,
  computeEffectiveAuthority,
  isAssignableTo,
  PERMISSION_CATALOGUE,
  permissionsInPool,
  poolOf,
} from "./permissions.js";

const active = {
  accountActive: true,
  superAdmin: false,
  pastorAssignments: null,
  contributorAssignments: null,
};
const sorted = (set: ReadonlySet<string>) => [...set].sort();

describe("permission catalogue", () => {
  it("has exactly three pools (the three roles), each non-empty, keys unique", () => {
    assert.equal(new Set(ALL_PERMISSIONS).size, ALL_PERMISSIONS.length);
    assert.deepEqual(
      [...new Set(PERMISSION_CATALOGUE.map((p) => p.pool))].sort(),
      ["CONTRIBUTOR", "PASTOR", "SUPER_ADMIN"],
    );
    assert.deepEqual(permissionsInPool("CONTRIBUTOR"), [
      "content.submit",
      "content.edit_own",
      "content.edit_assigned",
    ]);
    assert.deepEqual(permissionsInPool("PASTOR"), [
      "content.review",
      "content.publish",
      "contributors.view",
      "contributors.invite",
      "contributors.manage",
      "plans.manage",
      "announcements.manage",
      "comments.moderate",
      "analytics.view",
    ]);
    assert.deepEqual(permissionsInPool("SUPER_ADMIN"), [
      "pastor.appoint",
      "users.view",
      "users.manage",
      "permissions.manage",
    ]);
    for (const p of PERMISSION_CATALOGUE) assert.ok(p.description.length > 10);
  });

  it("pool assignability: Pastor ← PASTOR+CONTRIBUTOR, Contributor ← CONTRIBUTOR, nobody ← SUPER_ADMIN", () => {
    assert.deepEqual(ASSIGNABLE_POOLS, {
      PASTOR: ["PASTOR", "CONTRIBUTOR"],
      CONTRIBUTOR: ["CONTRIBUTOR"],
    });
    for (const key of ALL_PERMISSIONS) {
      const pool = poolOf(key);
      assert.equal(isAssignableTo("PASTOR", key), pool !== "SUPER_ADMIN", key);
      assert.equal(
        isAssignableTo("CONTRIBUTOR", key),
        pool === "CONTRIBUTOR",
        key,
      );
    }
  });
});

describe("effective permissions", () => {
  it("SUPER_ADMIN always has every registered permission, with nothing assigned", () => {
    const result = computeEffectiveAuthority({ ...active, superAdmin: true });
    assert.deepEqual(result.roles, ["SUPER_ADMIN"]);
    assert.deepEqual(sorted(result.permissions), [...ALL_PERMISSIONS].sort());
  });

  it("PASTOR receives only assigned Pastor and Contributor permissions", () => {
    const result = computeEffectiveAuthority({
      ...active,
      pastorAssignments: [
        "content.publish",
        "content.submit",
        "pastor.appoint", // SUPER_ADMIN pool: ignored
        "users.manage", // SUPER_ADMIN pool: ignored
        "made.up", // unknown: ignored
      ],
    });
    assert.deepEqual(result.roles, ["PASTOR"]);
    assert.deepEqual(sorted(result.permissions), [
      "content.publish",
      "content.submit",
    ]);
    assert.equal(
      computeEffectiveAuthority({ ...active, pastorAssignments: [] })
        .permissions.size,
      0,
      "a Pastor with no assignments has no permissions",
    );
  });

  it("CONTRIBUTOR receives only assigned Contributor permissions", () => {
    const result = computeEffectiveAuthority({
      ...active,
      contributorAssignments: [
        "content.submit",
        "content.publish", // PASTOR pool: ignored
        "contributors.manage", // PASTOR pool: ignored
        "permissions.manage", // SUPER_ADMIN pool: ignored
      ],
    });
    assert.deepEqual(result.roles, ["CONTRIBUTOR"]);
    assert.deepEqual(sorted(result.permissions), ["content.submit"]);
  });

  it("an inactive account (suspended, banned, deleted) has no roles or permissions at all", () => {
    const result = computeEffectiveAuthority({
      accountActive: false,
      superAdmin: true,
      pastorAssignments: ["content.publish"],
      contributorAssignments: ["content.submit"],
    });
    assert.deepEqual(result.roles, []);
    assert.equal(result.permissions.size, 0);
  });

  it("no role grant, no permissions", () => {
    assert.equal(computeEffectiveAuthority(active).permissions.size, 0);
  });
});
