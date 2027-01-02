import { auth } from "@clerk/nextjs/server";
import type { SuspendedMemberListResponse, UsersResponse } from "@repo/types";
import { Avatar, AvatarFallback } from "@repo/ui/components/avatar";
import { Badge } from "@repo/ui/components/badge";
import { linkClass } from "@repo/ui/components/links";
import { BanIcon } from "lucide-react";
import Link from "next/link";
import { Card, Feedback, Page, Unavailable } from "@/components/admin-ui";
import { ConfirmAction, SubmitButton } from "@/components/confirm-action";
import { SuspendedMembers } from "@/components/suspended-members";
import { loadAdmin } from "@/lib/admin-data";
import { ACCOUNT_STATUS, initials, ROLE_NAMES } from "@/lib/format";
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
      intro="Administration accounts, and members whose access is suspended. Platform administrators are added only from the server terminal."
    >
      <Feedback searchParams={params} />
      <Card title="Administration accounts">
        <ul className="-my-2 divide-y text-sm">
          {list.data.users.map((u) => {
            const name = u.name ?? "(no name)";
            const details = u.roles.includes("PASTOR")
              ? "/pastor"
              : u.contributorMembershipId === null
                ? null
                : `/contributors/${u.contributorMembershipId}`;
            const active = u.accountStatus === "ACTIVE";
            return (
              <li
                key={u.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4"
              >
                <Avatar aria-hidden className="size-10">
                  <AvatarFallback className="bg-muted font-semibold">
                    {initials(u.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium">
                    {details === null ? (
                      name
                    ) : (
                      <Link
                        href={details}
                        prefetch={false}
                        className={linkClass}
                      >
                        {name}
                      </Link>
                    )}
                  </p>
                  <p className="truncate text-muted-foreground">
                    {u.email ?? "no email"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {u.roles.map((r) => (
                    <Badge key={r} variant="info">
                      {ROLE_NAMES[r]}
                    </Badge>
                  ))}
                  {!active && (
                    <Badge variant="warning">
                      <BanIcon aria-hidden />
                      {ACCOUNT_STATUS[u.accountStatus]}
                    </Badge>
                  )}
                  {u.contributorStatus === "SUSPENDED" && (
                    <Badge variant="warning">
                      <BanIcon aria-hidden />
                      Contributor access suspended
                    </Badge>
                  )}
                </div>
                {!u.roles.includes("SUPER_ADMIN") &&
                  (active || u.accountStatus === "SUSPENDED") && (
                    <div className="flex flex-wrap gap-2">
                      {u.contributorStatus === null && active && (
                        <form action={addContributorAction}>
                          <input type="hidden" name="userId" value={u.id} />
                          <SubmitButton variant="outline" size="sm">
                            Make Contributor
                          </SubmitButton>
                        </form>
                      )}
                      {active ? (
                        <ConfirmAction
                          action={setUserStatusAction}
                          fields={{ userId: u.id, status: "SUSPENDED" }}
                          size="sm"
                          trigger="Suspend"
                          title={`Suspend ${name}?`}
                          description="They keep their roles but cannot use any of them until you reactivate the account."
                          confirm="Suspend account"
                        />
                      ) : (
                        <form action={setUserStatusAction}>
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="status" value="ACTIVE" />
                          <SubmitButton variant="outline" size="sm">
                            Reactivate
                          </SubmitButton>
                        </form>
                      )}
                    </div>
                  )}
              </li>
            );
          })}
        </ul>
      </Card>
      {suspended.ok && (
        <SuspendedMembers list={suspended.data} action={setUserStatusAction} />
      )}
      <p className="text-sm text-muted-foreground">
        Each Contributor’s name and permissions are set under{" "}
        <Link href="/contributors" className={linkClass}>
          Contributors
        </Link>
        .
      </p>
    </Page>
  );
}
