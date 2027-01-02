import type {
  ContributorDetailResponse,
  MeResponse,
  OwnProfileResponse,
  PastorOverviewResponse,
  StaffProfile,
} from "@repo/types";
import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

const sent: unknown[][] = [];
let redirected = "";
let replies: Record<string, unknown> = {};

mock.module("server-only", { namedExports: {} });
mock.module("@clerk/nextjs", {
  namedExports: { useAuth: () => ({}), useClerk: () => ({}) },
});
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
    notFound: () => {
      throw new Error("not found");
    },
    useRouter: () => ({ replace: () => {} }),
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
  },
});
mock.module("@/lib/api", {
  namedExports: {
    ApiRequestError: class extends Error {},
    apiGet: (path: string) => Promise.resolve(replies[path]),
    apiSend: (...args: unknown[]) => {
      sent.push(args);
      return Promise.resolve({ status: "pending" });
    },
  },
});

const USER = "0f8fad5b-d9cb-469f-a165-70867728950e";
const MEMBERSHIP = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

const profile: StaffProfile = {
  id: USER,
  name: "Mary Wanjiku",
  email: "sunny.mary@example.com",
  officialName: { firstName: "Mary", lastName: "Wanjiku" },
  signInName: "Sunny M",
  accountStatus: "ACTIVE",
  accountSince: "2026-03-04T00:00:00.000Z",
  publishedSermons: 3,
  canEditName: true,
};
const me = (over: Partial<MeResponse> = {}): MeResponse => ({
  access: "GRANTED",
  userId: "a",
  name: "Peter Otieno",
  accountStatus: "ACTIVE",
  roles: ["PASTOR"],
  permissions: [
    "contributors.view",
    "contributors.invite",
    "contributors.manage",
  ],
  contributorStatus: null,
  ...over,
});
const detail: ContributorDetailResponse = {
  membershipId: MEMBERSHIP,
  profile,
  status: "ACTIVE",
  contributorSince: "2026-03-05T00:00:00.000Z",
  removedAt: null,
  permissions: ["content.submit"],
  isSelf: false,
};
const permissions = {
  permissions: [
    { key: "content.submit", pool: "CONTRIBUTOR", description: "" },
    { key: "contributors.view", pool: "PASTOR", description: "" },
  ],
};

describe("staff names and details", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: ContributorPage } =
    await import("@/app/(protected)/contributors/[id]/page");
  const { default: ContributorsPage } =
    await import("@/app/(protected)/contributors/page");
  const { default: PastorPage } = await import("@/app/(protected)/pastor/page");
  const { AccountView } = await import("@/components/account-view");
  const actions = await import("@/app/(protected)/actions");
  const searchParams = Promise.resolve({});

  const contributorHtml = async (
    over: Partial<ContributorDetailResponse> = {},
    caller = me(),
  ) => {
    replies = {
      [`/v1/admin/contributors/${MEMBERSHIP}`]: { ...detail, ...over },
      "/v1/admin/me": caller,
      "/v1/admin/permissions": permissions,
    };
    return renderToStaticMarkup(
      await ContributorPage({
        params: Promise.resolve({ id: MEMBERSHIP }),
        searchParams,
      }),
    );
  };

  it("shows a Contributor's details with the forms a manager may use", async () => {
    const html = await contributorHtml();
    for (const text of [
      /Mary Wanjiku/,
      /sunny\.mary@example\.com/,
      /Sunny M/,
      /name="firstName"[^>]*value="Mary"/,
      /name="lastName"[^>]*value="Wanjiku"/,
      /Save permissions/,
      /Suspend/,
      /Remove/,
    ]) {
      assert.match(html, text);
    }
  });

  it("offers a viewer, or the person themselves, nothing to change", async () => {
    const readOnly = { ...profile, canEditName: false };
    for (const html of [
      await contributorHtml(
        { profile: readOnly },
        me({ permissions: ["contributors.view"] }),
      ),
      await contributorHtml({ profile: readOnly, isSelf: true }),
    ]) {
      assert.match(html, /Mary Wanjiku/);
      assert.doesNotMatch(html, /Save name|Save permissions|Suspend|Remove/);
    }
  });

  it("lists Contributors with a link to each, and asks for a name when inviting", async () => {
    replies = {
      "/v1/admin/contributors": {
        contributors: [
          {
            membershipId: MEMBERSHIP,
            user: { id: USER, name: "Sunny M", email: profile.email },
            officialNameSet: false,
            status: "ACTIVE",
            accountStatus: "ACTIVE",
            permissions: [],
          },
        ],
        pendingInvitations: [
          {
            id: USER,
            purpose: "CONTRIBUTOR",
            name: "Ann Mwangi",
            email: "ann@example.com",
            status: "PENDING",
            createdAt: "2026-03-04T00:00:00.000Z",
            expiresAt: null,
          },
        ],
      },
      "/v1/admin/me": me(),
    };
    const html = renderToStaticMarkup(await ContributorsPage({ searchParams }));
    assert.match(html, new RegExp(`href="/contributors/${MEMBERSHIP}"`));
    assert.match(html, /Official name not set/);
    assert.match(html, /Ann Mwangi/);
    assert.match(html, /name="firstName"/);
    assert.match(html, /name="lastName"/);
  });

  it("shows the Pastor's details and says when they cannot manage Contributors", async () => {
    const overview: PastorOverviewResponse = {
      active: {
        id: USER,
        status: "ACTIVE",
        user: { id: USER, name: profile.name, email: profile.email },
        activatedAt: "2026-03-05T00:00:00.000Z",
        endedAt: null,
        endReason: null,
        permissions: [],
      },
      activeProfile: { ...profile, officialName: null, name: "Sunny M" },
      pendingInvitation: null,
      history: [],
      candidates: [],
    };
    replies = {
      "/v1/admin/pastor": overview,
      "/v1/admin/permissions": permissions,
    };
    const html = renderToStaticMarkup(await PastorPage({ searchParams }));
    assert.match(html, /Pastor since/);
    assert.match(html, /No official name is set/);
    assert.match(html, /cannot fully manage Contributors yet/);
  });

  it("tells each person on their own account page who sets their name", () => {
    const own: OwnProfileResponse = {
      profile: { ...profile, canEditName: false },
      pastorSince: null,
      contributorSince: "2026-03-05T00:00:00.000Z",
    };
    const contributor = renderToStaticMarkup(
      <AccountView me={me({ roles: ["CONTRIBUTOR"] })} own={own} />,
    );
    assert.match(contributor, /sunny\.mary@example\.com/);
    assert.match(contributor, /Contributor since/);
    assert.match(contributor, /The Pastor or the platform administrator sets/);
    assert.doesNotMatch(contributor, /Save name/);
    const admin = renderToStaticMarkup(
      <AccountView
        me={me({ roles: ["SUPER_ADMIN"] })}
        own={{ ...own, contributorSince: null }}
      />,
    );
    assert.match(admin, /Change your name, email address/);
  });

  it("sends only the expected fields and returns to the right page", async () => {
    const form = (fields: Record<string, string>) => {
      const data = new FormData();
      for (const [k, v] of Object.entries(fields)) data.set(k, v);
      return data;
    };
    const name = { firstName: " Mary ", lastName: "Wanjiku" };
    const clean = { firstName: "Mary", lastName: "Wanjiku" };
    const send = async (
      action: (f: FormData) => Promise<void>,
      fields: Record<string, string>,
    ) => {
      sent.length = 0;
      await action(form(fields));
      return [sent[0]?.[0], sent[0]?.[1], sent[0]?.[3], redirected];
    };
    assert.deepEqual(
      await send(actions.setOfficialNameAction, { userId: USER, ...name }),
      [
        "PUT",
        `/v1/admin/users/${USER}/name`,
        clean,
        "/pastor?notice=name-saved",
      ],
    );
    assert.deepEqual(
      await send(actions.setOfficialNameAction, {
        userId: USER,
        membershipId: MEMBERSHIP,
        ...name,
      }),
      [
        "PUT",
        `/v1/admin/users/${USER}/name`,
        clean,
        `/contributors/${MEMBERSHIP}?notice=name-saved`,
      ],
    );
    assert.deepEqual(
      await send(actions.inviteContributorAction, {
        email: "a@example.com",
        ...name,
      }),
      [
        "POST",
        "/v1/admin/contributors/invitations",
        { ...clean, email: "a@example.com" },
        "/contributors?notice=invitation-sent",
      ],
    );
    const [, , , target] = await send(actions.setContributorStatusAction, {
      membershipId: "//evil.example",
      status: "ACTIVE",
    });
    assert.equal(
      target,
      "/contributors?notice=status-saved",
      "no open redirect",
    );
  });
});
