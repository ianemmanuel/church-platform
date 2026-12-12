import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

const sent: unknown[][] = [];
let redirected = "";

mock.module("@clerk/nextjs/server", {
  namedExports: {
    auth: Object.assign(
      () => Promise.resolve({ getToken: () => Promise.resolve("token") }),
      { protect: () => Promise.resolve() },
    ),
  },
});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("next/navigation", {
  namedExports: {
    redirect: (target: string) => {
      redirected = target;
    },
  },
});
mock.module("@/lib/api", {
  namedExports: {
    ApiRequestError: class extends Error {},
    apiSend: (...args: unknown[]) => {
      sent.push(args);
      return Promise.resolve({});
    },
  },
});

const list = {
  items: [
    {
      userId: "0f8fad5b-d9cb-469f-a165-70867728950e",
      name: "Noa",
      memberSince: "2026-03-04T00:00:00.000Z",
    },
  ],
  page: 1,
  pageSize: 20,
  total: 1,
};

describe("suspended members", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { SuspendedMembers } = await import("@/components/suspended-members");
  const { setUserStatusAction } = await import("@/app/(protected)/actions");
  const action = () => Promise.resolve();

  it("lists each member with a reactivate control", () => {
    const html = renderToStaticMarkup(
      <SuspendedMembers list={list} action={action} />,
    );
    assert.match(html, /Noa/);
    assert.match(html, /2026-03-04/);
    assert.match(html, /name="status" value="ACTIVE"/);
    assert.match(html, /name="userId" value="0f8fad5b/);
    assert.match(html, /Reactivate/);
  });

  it("says so when nobody is suspended", () => {
    const html = renderToStaticMarkup(
      <SuspendedMembers
        list={{ ...list, items: [], total: 0 }}
        action={action}
      />,
    );
    assert.match(html, /No member is suspended/);
    assert.doesNotMatch(html, /Reactivate/);
  });

  it("sends reactivation and suspension to the account-status API", async () => {
    for (const status of ["ACTIVE", "SUSPENDED"]) {
      const form = new FormData();
      form.set("userId", "abc");
      form.set("status", status);
      await setUserStatusAction(form);
      assert.deepEqual(sent.at(-1), [
        "POST",
        "/v1/admin/users/abc/status",
        "token",
        { status },
      ]);
      assert.equal(redirected, "/users?notice=status-saved");
    }
  });
});
