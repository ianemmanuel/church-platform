import { auth } from "@clerk/nextjs/server";
import type { UsersResponse } from "@repo/types";
import {
  Badge,
  Card,
  Feedback,
  Page,
  secondaryButtonClass,
  Unavailable,
} from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";
import { addContributorAction, setUserStatusAction } from "../actions";

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const list = await loadAdmin<UsersResponse>("/v1/admin/users");
  const params = await searchParams;
  if (!list.ok) {
    return (
      <Page title="Accounts">
        <Unavailable status={list.status} code={list.code} />
      </Page>
    );
  }

  return (
    <Page
      title="Privileged accounts"
      intro="Everyone with an account in the administration application. SUPER_ADMIN is granted only from the server terminal, never here."
    >
      <Feedback searchParams={params} />
      <Card title="Accounts">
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
      <Card title="Contributor permissions">
        <p className="text-sm text-muted-foreground">
          Manage Contributor permissions and status under Contributors (you hold
          contributors.manage).
        </p>
      </Card>
    </Page>
  );
}
