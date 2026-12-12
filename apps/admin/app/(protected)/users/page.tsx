import { auth } from "@clerk/nextjs/server";
import type { SuspendedMemberListResponse, UsersResponse } from "@repo/types";
import {
  Badge,
  Card,
  Feedback,
  Page,
  secondaryButtonClass,
  Unavailable,
} from "@/components/admin-ui";
import { SuspendedMembers } from "@/components/suspended-members";
import { loadAdmin } from "@/lib/admin-data";
import { addContributorAction, setUserStatusAction } from "../actions";

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const params = await searchParams;
  const memberPage = Math.max(
    Number.parseInt(String(params["members"] ?? "1"), 10) || 1,
    1,
  );
  const [list, suspended] = await Promise.all([
    loadAdmin<UsersResponse>("/v1/admin/users"),
    // Refused without users.manage, and then simply not shown.
    loadAdmin<SuspendedMemberListResponse>(
      `/v1/admin/users/suspended-members?page=${memberPage}`,
    ),
  ]);
  if (!list.ok) {
    return (
      <Page title="Accounts">
        <Unavailable status={list.status} code={list.code} />
      </Page>
    );
  }

  return (
    <Page
      title="Accounts"
      intro="Administration accounts, and members whose access is suspended. SUPER_ADMIN is granted only from the server terminal, never here."
    >
      <Feedback searchParams={params} />
      <Card title="Administration accounts">
        <ul className="divide-y text-sm">
          {list.data.users.map((u) => (
            <li
              key={u.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="space-y-1">
                <span className="block font-medium">
                  {u.name ?? "(no name)"}
                </span>
                <span className="block text-muted-foreground">
                  {u.email ?? "no email"}
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <Badge
                    tone={u.accountStatus === "ACTIVE" ? "default" : "warning"}
                  >
                    {u.accountStatus}
                  </Badge>
                  {u.roles.map((r) => (
                    <Badge key={r}>{r}</Badge>
                  ))}
                  {u.contributorStatus === "SUSPENDED" && (
                    <Badge tone="warning">contributor suspended</Badge>
                  )}
                </span>
              </span>
              {!u.roles.includes("SUPER_ADMIN") &&
                (u.accountStatus === "ACTIVE" ||
                  u.accountStatus === "SUSPENDED") && (
                  <span className="flex gap-2">
                    <form action={setUserStatusAction}>
                      <input type="hidden" name="userId" value={u.id} />
                      <input
                        type="hidden"
                        name="status"
                        value={
                          u.accountStatus === "ACTIVE" ? "SUSPENDED" : "ACTIVE"
                        }
                      />
                      <button type="submit" className={secondaryButtonClass}>
                        {u.accountStatus === "ACTIVE"
                          ? "Suspend"
                          : "Reactivate"}
                      </button>
                    </form>
                    {u.contributorStatus === null &&
                      u.accountStatus === "ACTIVE" && (
                        <form action={addContributorAction}>
                          <input type="hidden" name="userId" value={u.id} />
                          <button
                            type="submit"
                            className={secondaryButtonClass}
                          >
                            Make Contributor
                          </button>
                        </form>
                      )}
                  </span>
                )}
            </li>
          ))}
        </ul>
      </Card>
      {suspended.ok && (
        <SuspendedMembers list={suspended.data} action={setUserStatusAction} />
      )}
      <Card title="Contributor permissions">
        <p className="text-sm text-muted-foreground">
          Manage Contributor permissions and status under Contributors (you hold
          contributors.manage).
        </p>
      </Card>
    </Page>
  );
}
